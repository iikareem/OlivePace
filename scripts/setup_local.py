"""Local release checks. No private provider settings are passed to npm or Selenium."""
from __future__ import annotations

import json
import os
import re
import socket
import struct
import subprocess
import sys
import time
from datetime import date
from pathlib import Path
from urllib.request import Request, build_opener

from setup_support import Blocked, Failed, HIDDEN, PRIVATE, PUBLIC, ROOT, child_env, command, digest, inputs
from setup_supabase import NoRedirects, configured_ref, local_versions, valid_key

NEXT = ROOT / ".next"
WORKER = ROOT / "public/sw.js"
VENV = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PYTHON = str(VENV) if VENV.is_file() else sys.executable
PY_PATH = {"PATH": str(Path(PYTHON).parent) + os.pathsep + os.environ.get("PATH", "")}
ARTIFACTS = (NEXT / "BUILD_ID", NEXT / "server/app/manifest.webmanifest.body", WORKER)
BROWSER = ("tests/e2e/browser.py", "tests/e2e/requirements.txt")
CODE = ("src/**/*.tsx", "src/**/*.ts", "src/**/*.css", "next.config.ts", "tsconfig.json",
        "postcss.config.mjs", "public/*.svg", "public/*.png", "public/*.webp")


def npm(*args, extra=None, timeout=180):
    code, log = command(["npm", *args], extra=extra, timeout=timeout)
    if code:
        if any(marker in log for marker in ("ENOTFOUND", "EAI_AGAIN", "ECONNRESET", "ETIMEDOUT")):
            raise Blocked("npm registry unavailable")
        raise Failed("check npm " + " ".join(args) + " locally")


def dependencies():
    node_code, node = command(["node", "--version"])
    npm_code, version = command(["npm", "--version"])
    if node_code or not node.startswith("v24.") or npm_code or not version.startswith("11."):
        raise Blocked("requires Node 24 and npm 11")
    npm("ls", "--depth=0", "--json")
    return "Node 24, npm 11 and installed dependencies"


def selenium_version():
    code, version = command([PYTHON, "-c", "import selenium;print(selenium.__version__)"])
    expected = (ROOT / "tests/e2e/requirements.txt").read_text().strip()
    if code or expected != "selenium==" + version:
        raise Blocked("install tests/e2e/requirements.txt in .venv")
    return "Python Selenium " + version


def app_settings(env):
    # Explicit empty values also prevent accidental fallback to a private key in .env.
    if env.get(PUBLIC[0]) or env.get(PUBLIC[1]):
        if not configured_ref(env) or not env.get(PUBLIC[0]) or not valid_key(env.get(PUBLIC[1], "")):
            raise Blocked("use a valid public client configuration or omit both values")
        return {key: env[key] for key in PUBLIC}
    return dict.fromkeys(PUBLIC, "")


def release_files(env):
    sensitive = [".env.local", ".env.setup.local", ".olivepace/finish-setup-v1.json",
                 "supabase/.temp/project-ref"]
    code, files = command(["git", "ls-files", "--", ".env*", ".olivepace", "supabase/.temp"])
    if code:
        raise Blocked("Git index unavailable for secret checks")
    if any(path != ".env.example" for path in files.splitlines()):
        raise Failed("private setup file tracked in Git")
    code, tracked = command(["git", "ls-files", "--cached", "--ignored", "--exclude-per-directory=.gitignore"])
    if code:
        raise Blocked("Git ignore rules unavailable for release checks")
    if tracked.strip():
        raise Failed("Git tracks files excluded by the project ignore rules")
    code, ignored = command(["git", "check-ignore", "--", *sensitive])
    if code or set(ignored.splitlines()) != set(sensitive):
        raise Failed("missing local secret exclusions")
    excluded = [env[k].encode() for k in PRIVATE if k != "OLIVEPACE_PROJECT_REF" and len(env.get(k, "")) >= 8]
    for path in [WORKER, *(NEXT / "static").rglob("*.js")]:
        data = path.read_bytes()
        if any(token in data for token in excluded) or re.search(rb"sb_secret_[A-Za-z0-9_-]{20,}", data):
            raise Failed("private value detected in browser artifacts, do not deploy")
    exclusions = set((ROOT / ".vercelignore").read_text().splitlines())
    if not {".env*", ".olivepace/", "supabase/.temp/"}.issubset(exclusions):
        raise Failed("missing deploy exclusions")
    notices = (ROOT / "public/third-party-notices.txt").read_text(encoding="utf-8").splitlines()
    dependencies = json.loads((ROOT / "package.json").read_bytes())["dependencies"]
    if not all(f"{name} {version}" in notices for name, version in dependencies.items()):
        raise Failed("third-party notices do not match runtime versions")
    return "local exclusions, direct package notices and client bundles"


def validate_artifacts():
    if not all(path.is_file() and path.stat().st_size for path in ARTIFACTS):
        raise Failed("missing production PWA artifacts")
    build_id = ARTIFACTS[0].read_text().strip()
    manifest = json.loads(ARTIFACTS[1].read_bytes())
    if (manifest.get("id"), manifest.get("name"), manifest.get("start_url"),
            manifest.get("scope"), manifest.get("display")) != ("/", "OlivePace", "/today", "/", "standalone"):
        raise Failed("incorrect identity, scope or start route")
    icons = {(i.get("src"), i.get("sizes"), i.get("purpose", "any")) for i in manifest["icons"]}
    for file, size, purpose in (("icon-192", 192, "any"), ("icon-512", 512, "any"),
                                ("icon-maskable", 512, "maskable"), ("apple-touch-icon", 180, None)):
        data = (ROOT / f"public/{file}.png").read_bytes()
        if not data.startswith(b"\x89PNG\r\n\x1a\n") or struct.unpack(">II", data[16:24]) != (size, size):
            raise Failed("install icon dimensions")
        if purpose and (f"/{file}.png", f"{size}x{size}", purpose) not in icons:
            raise Failed("missing manifest icon")
    worker = WORKER.read_text(encoding="utf-8")
    if not build_id or any(x not in worker for x in (build_id, "/offline", "/manifest.webmanifest")):
        raise Failed("worker does not match this build")
    chunks = list((NEXT / "static").rglob("*.js"))
    if not chunks or any(marker in file.read_bytes() for file in chunks
                         for marker in (b"olivepace:preview:v1", b"Write the project introduction")):
        raise Failed("missing app bundles or development sample in production")
    return "install icons, scope, worker revision and production isolation"


class Loopback:
    """Start and stop only a loopback process created by this run."""
    def __init__(self, port, *, dev=False, env=None):
        self.port, self.dev, self.extra = port, dev, env
        self.origin = f"http://127.0.0.1:{port}"
        self.process = None

    def listening(self):
        try:
            with socket.create_connection(("127.0.0.1", self.port), timeout=.3):
                return True
        except OSError:
            return False

    def start(self):
        if self.process is not None:
            raise Failed("server already running")
        if self.listening():
            if not self.dev:
                raise Blocked("free port 3100 for the isolated production server")
        else:
            self.process = subprocess.Popen(
                ["node", "node_modules/next/dist/bin/next", "dev" if self.dev else "start",
                 "--hostname", "127.0.0.1", "--port", str(self.port)], cwd=ROOT,
                env=child_env(self.extra), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, creationflags=HIDDEN)
            for _ in range(200):
                if self.process.poll() is not None:
                    raise Blocked("loopback server could not start")
                if self.listening():
                    break
                time.sleep(.1)
        path = "/preview" if self.dev else "/manifest.webmanifest"
        try:
            with build_opener(NoRedirects()).open(Request(self.origin + path), timeout=45) as res:
                if b"OlivePace" not in res.read(512 * 1024):
                    raise Blocked("wrong loopback application")
        except OSError:
            raise Blocked("OlivePace loopback not reachable") from None
        if not self.dev and self.process.poll() is not None:
            raise Blocked("private loopback server unavailable")

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
        self.process = None


def fingerprints(env):
    packages = inputs("package-lock.json", "package.json", ".nvmrc")
    app = inputs(*CODE, "scripts/build-worker.mjs", extra=packages)
    client = digest(*(env.get(key, "") for key in PUBLIC))
    desktop = ("desktop/*.ts", "desktop/*.tsx", "desktop/electron/*.ts")
    stamps = {
        "Lint": inputs("eslint.config.mjs", "tests/**/*.ts", "scripts/*.mjs", "desktop/*.mjs",
                       "desktop/electron/*.mjs", *desktop, extra=app),
        "TypeScript": inputs("tests/**/*.ts", *desktop, extra=app),
        "Vitest incl. PostgreSQL rollback": inputs("src/**/*.ts", "tests/**/*.ts", *desktop, "tests/database/**/*.sql",
                "supabase/migrations/*.sql", extra=packages),
        "Production build": digest(app, client),
        "npm audit": digest(packages, date.today().isoformat()),
    }
    for file in ("preview", "workspace", "categories", "editors", "layout", "accessibility", "reflow", "pwa"):
        stamps[file] = inputs(*BROWSER, f"tests/e2e/{file}.py",
                              *(["tests/e2e/workspace.py"] if file in ("layout", "accessibility", "reflow", "categories", "editors") else []),
                              *(["tests/e2e/cache-probe.ts"] if file == "categories" else []),
                              extra=digest(app, client if file == "pwa" else ""))
    return stamps


def run_local(checks, env):
    versions = checks.run("Local migration validation", lambda: f"{len(local_versions())} ordered transactions",
                          stamp=inputs("supabase/migrations/*.sql", "scripts/setup_supabase.py"))
    deps = checks.run("Environment", dependencies)
    selenium = checks.run("Browser dependency", selenium_version)
    stamps = fingerprints(env)

    def verify(key, operation, enabled=deps):
        return checks.run(key, operation, stamp=stamps[key], ready=enabled)

    checks.run("Setup safety tests", safety_tests, stamp=inputs("tests/setup/*.py", "scripts/*.py", "tests/e2e/hosted.py"))
    verify("Lint", lambda: npm("run", "lint"))
    verify("TypeScript", lambda: npm("run", "typecheck"))
    tests = verify("Vitest incl. PostgreSQL rollback", lambda: npm("test"))
    verify("npm audit", lambda: npm("audit", "--json"))
    if not all(p.is_file() and p.stat().st_size for p in ARTIFACTS):
        checks.values.pop("Production build", None)
    built = verify("Production build", lambda: npm("run", "build", extra=app_settings(env), timeout=360))
    evidence = inputs(".next/BUILD_ID", ".next/server/app/manifest.webmanifest.body", "public/sw.js",
                      ".next/static/**/*.js", "scripts/setup_local.py", extra=stamps["Production build"])
    install = checks.run("PWA readiness", validate_artifacts, stamp=evidence, ready=built)
    private = checks.run("Release file safety", lambda: release_files(env), ready=built)
    server = Loopback(int(os.getenv("OLIVEPACE_PORT", "3000")), dev=True)
    started = False

    def journey(name):
        nonlocal started
        if name != "pwa" and not started:
            server.start()
            started = True
        extra = {**PY_PATH, "OLIVEPACE_PORT": str(server.port)}
        if name in ("accessibility", "reflow"):
            code, out = command([PYTHON, f"tests/e2e/{name}.py"], extra=extra, timeout=210)
            if code:
                defects = re.findall(r"(?:en|ar-EG)/[a-z]+ [a-z0-9-]+", out)
                raise Failed(", ".join(defects[:5]) or f"run tests/e2e/{name}.py for diagnostics")
        else:
            npm("run", "test:" + ("e2e" if name == "preview" else name), extra=extra)

    try:
        for name in ("preview", "workspace", "categories", "editors", "layout", "accessibility", "reflow", "pwa"):
            verify(name, lambda: journey(name), deps and selenium and (name != "pwa" or install))
    finally:
        server.stop()
    return versions and tests, built and install and private, selenium


def safety_tests():
    code, output = command([PYTHON, "-m", "unittest", "discover", "-s", "tests/setup"])
    count = re.search(r"Ran ([1-9][0-9]*) test", output)
    if code or not count:
        raise Failed("run python -m unittest discover -s tests/setup")
    return count[1] + " offline tests"
