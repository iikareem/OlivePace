"""Small, secret-free process and checkpoint helpers for OlivePace setup."""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / ".olivepace" / "finish-setup-v1.json"
PUBLIC = ("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
PRIVATE = ("SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD", "OLIVEPACE_PROJECT_REF",
           "OLIVEPACE_TEST_EMAIL_A", "OLIVEPACE_TEST_EMAIL_B")
HIDDEN = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class Blocked(Exception):
    """A missing prerequisite, safe to describe without the underlying exception."""


class Failed(Exception):
    """An unexpected result, with a fixed diagnostic message."""


def digest(*values: str) -> str:
    return hashlib.sha256("\0".join(values).encode()).hexdigest()


def inputs(*patterns: str, extra: str = "") -> str:
    files = sorted({p for pattern in patterns for p in ROOT.glob(pattern) if p.is_file()})
    result = hashlib.sha256(extra.encode())
    for path in files:
        result.update(path.relative_to(ROOT).as_posix().encode() + b"\0")
        result.update(hashlib.sha256(path.read_bytes()).digest())
    return result.hexdigest()


def settings() -> dict[str, str]:
    # Never source a shell file, import a parent project's environment or expand commands.
    env = {}
    for name in (".env", ".env.production", ".env.local", ".env.production.local", ".env.setup.local"):
        path = ROOT / name
        if not path.is_file() or path.is_symlink():
            continue
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.strip().removeprefix("export ").partition("=")
            key, value = key.strip(), value.strip()
            if not sep or key not in (*PUBLIC, *PRIVATE):
                continue
            if value[:1] in ("'", '"') and value[-1:] == value[:1]:
                value = value[1:-1]
            else:
                value = value.partition(" #")[0].strip()
            env[key] = value
    env.update({key: os.environ[key] for key in (*PUBLIC, *PRIVATE) if key in os.environ})
    return env


def child_env(extra: dict | None = None) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(
        ("SUPABASE_", "OLIVEPACE_", "NEXT_PUBLIC_SUPABASE_", "GOOGLE_", "SMTP_"))}
    env.update({"CI": "true", "NO_COLOR": "1", "NEXT_TELEMETRY_DISABLED": "1",
                "DO_NOT_TRACK": "1", "SE_AVOID_STATS": "true", "SUPABASE_TELEMETRY_DISABLED": "1"})
    if extra:
        env.update(extra)
    return env


def command(args: list[str], *, extra=None, timeout=90, cwd=ROOT) -> tuple[int, str]:
    executable = shutil.which(args[0])
    if not executable:
        raise Blocked("required executable unavailable")
    try:
        result = subprocess.run([executable, *args[1:]], cwd=cwd, env=child_env(extra),
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, timeout=timeout,
                                creationflags=HIDDEN, shell=False, check=False)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise Blocked("command unavailable or timed out") from exc
    return result.returncode, result.stdout.decode("utf-8", errors="replace").strip()


class Checks:
    """Only successful fingerprints and non-sensitive counters go to disk."""
    def __init__(self, path: Path = STATE):
        self.path = path
        self.results: dict[str, str] = {}
        self.values: dict[str, str] = {}
        if path.is_symlink() or path.parent.is_symlink():
            raise Failed("unsafe checkpoint location")
        if path.exists():
            try:
                previous = json.loads(path.read_text(encoding="utf-8"))
                if previous["version"] == 1 and isinstance(previous["passes"], dict):
                    self.values = {k: v for k, v in previous["passes"].items()
                                   if isinstance(v, str) and re.fullmatch("[a-f0-9]{64}", v)}
            except (KeyError, TypeError, ValueError, OSError):
                raise Failed("checkpoint unreadable; preserve it and review the setup state") from None

    def save(self):
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile("w", dir=self.path.parent, encoding="utf-8",
                                         delete=False, suffix=".tmp") as file:
            json.dump({"version": 1, "passes": self.values}, file, sort_keys=True, indent=2)
            file.write("\n")
        os.replace(file.name, self.path)

    def report(self, name: str, status: str, detail=""):
        self.results[name] = status
        print(f"{status:<7} {name}" + (f" - {detail}" if detail else ""), flush=True)

    def has(self, name: str, stamp: str) -> bool:
        return self.values.get(name) == stamp

    def run(self, name, operation, *, stamp=None, ready=True, prerequisite="missing prerequisite"):
        if not ready:
            self.report(name, "BLOCKED", prerequisite)
            return False
        if stamp and self.has(name, stamp):
            self.report(name, "PASS", "checkpoint")
            return True
        try:
            detail = operation()
            if stamp:
                self.values[name] = stamp
                self.save()
            self.report(name, "PASS", detail)
            return True
        except Blocked as exc:
            self.report(name, "BLOCKED", str(exc))
        except Failed as exc:
            self.report(name, "FAIL", str(exc))
        except Exception as exc:
            # Driver, SDK, HTTP and shell exceptions can contain credentials and URLs.
            self.report(name, "FAIL", type(exc).__name__)
        return False

    def summary(self):
        counts = {s: list(self.results.values()).count(s) for s in ("PASS", "FAIL", "BLOCKED")}
        print("  ".join(f"{s} {n}" for s, n in counts.items()))
        return 1 if counts["FAIL"] else 2 if counts["BLOCKED"] else 0
