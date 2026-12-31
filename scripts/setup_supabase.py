"""Read-only hosted preflight. The only write path requires a previously reviewed plan."""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from setup_support import Blocked, Checks, Failed, PUBLIC, ROOT, command, digest, inputs

API = "https://api.supabase.com/v1"
CALLBACK = "http://127.0.0.1:3100/auth/callback"
DESKTOP_CALLBACK = "http://127.0.0.1:*/auth/callback/*"
REF = r"[a-z0-9]{20}"
TEST_NAME = re.compile(r"olivepace(?:[ _-](?:test|qa|dev|staging|preview|sandbox))?", re.I)
CLI_VERSION = "3.8.0"
MIGRATIONS = ROOT / "supabase" / "migrations"


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request(url, headers, *, body=None, deny=False):
    # Never return provider error bodies, secrets or a redirect target to the caller.
    req = Request(url, headers={"Accept": "application/json", **headers}, data=body)
    try:
        with build_opener(NoRedirects()).open(req, timeout=15) as res:
            if deny:
                raise Failed("anonymous read unexpectedly succeeded")
            return json.load(res)
    except HTTPError as exc:
        if exc.code in (401, 403) and deny:
            # An invalid API key must never count as a working permission policy.
            try:
                permission = json.load(exc).get("code")
            except (ValueError, AttributeError):
                permission = None
            if permission == "42501":
                return
            raise Blocked("could not confirm a PostgreSQL permission denial") from None
        if exc.code in (401, 403, 404, 429) or exc.code >= 500:
            raise Blocked(f"provider access or availability (HTTP {exc.code})") from None
        raise Failed(f"provider rejected preflight (HTTP {exc.code})") from None
    except (URLError, TimeoutError, OSError):
        raise Blocked("provider unreachable") from None


def local_versions(directory: Path = MIGRATIONS):
    versions = []
    for file in sorted(directory.glob("*.sql")):
        match = re.fullmatch(r"(\d+)_[a-z0-9_]+\.sql", file.name)
        if not match or file.is_symlink() or not file.is_file() or directory.is_symlink():
            raise Failed("invalid migration path")
        if versions and int(match[1]) <= int(versions[-1]):
            raise Failed("duplicate or unordered migration versions")
        sql = re.sub(r"--[^\n]*", "", file.read_text(encoding="utf-8")).strip()
        if not re.fullmatch(r"begin\s*;.+commit\s*;", sql, re.I | re.S):
            raise Failed("migration missing transaction boundary")
        versions.append(match[1])
    if not versions:
        raise Failed("missing migration files")
    return versions


def pending_versions(local, remote):
    if not isinstance(remote, list) or not all(isinstance(item, dict) and
                                               str(item.get("version", "")).isdigit() for item in remote):
        raise Failed("invalid migration history")
    versions = sorted((str(item["version"]) for item in remote), key=int)
    if local[:len(versions)] != versions:
        raise Failed("unexpected migration history, review before proceeding")
    return local[len(versions):]


def configured_ref(env):
    url = env.get(PUBLIC[0], "")
    match = re.fullmatch(rf"https://({REF})\.supabase\.co/?", url)
    ref = env.get("OLIVEPACE_PROJECT_REF", "")
    if url and not match:
        raise Blocked("use a hosted Supabase project URL")
    if ref and (not re.fullmatch(REF, ref) or (match and ref != match[1])):
        raise Failed("project references do not match")
    return ref or (match[1] if match else "")


def valid_key(key):
    return bool(re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", key))


def auth_requirements(config):
    missing = []
    if not config.get("external_email_enabled") or config.get("mailer_autoconfirm") is not False:
        missing.append("email confirmation")
    if config.get("mailer_otp_length") != 6 or not 0 < (config.get("mailer_otp_exp") or 0) <= 86400:
        missing.append("six-digit OTP/expiry")
    for field in ("confirmation", "magic_link"):
        if not re.search(r"{{\s*\.Token\s*}}", config.get(f"mailer_templates_{field}_content") or ""):
            missing.append(field + " template")
    if not config.get("external_google_enabled"):
        missing.append("Google provider")
    if CALLBACK not in [s.strip() for s in (config.get("uri_allow_list") or "").split(",")]:
        missing.append("exact callback")
    if not (config.get("smtp_host") or config.get("hook_send_email_enabled")):
        missing.append("non-team mail sender")
    return missing


class Project:
    def __init__(self, env):
        self.env = env
        self.ref = ""
        self.cli = []
        self.verified = self.free = self.public = self.ready = self.test_target = False
        self.auth = {}
        self.providers = {}
        self.slug = ""
        self.plan = ""
        self.pending = []
        self.current = False
        self.published = False

    def cli_check(self):
        if shutil.which("supabase"):
            code, out = command(["supabase", "--version"])
            if not code and CLI_VERSION in out.split():
                self.cli = ["supabase"]
        if not self.cli:
            cmd = ["npx", "--yes", "supabase@" + CLI_VERSION, "--version"]
            code, out = command([cmd[0], "--offline", *cmd[1:]])
            if code:
                code, out = command(cmd)
            if code or CLI_VERSION not in out.split():
                raise Blocked("install the pinned Supabase CLI")
            self.cli = ["npx", "--offline", "--yes", "supabase@" + CLI_VERSION]
        return CLI_VERSION

    def run_cli(self, *args, database=False):
        if not self.cli:
            raise Blocked("Supabase CLI missing")
        keys = ("SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD") if database else ("SUPABASE_ACCESS_TOKEN",)
        extra = {key: self.env[key] for key in keys if self.env.get(key)}
        # Restrict CLI discovery to this checkout even when no link has been created.
        return command([*self.cli, *args, "--workdir", str(ROOT)], extra=extra, timeout=120)

    def api(self, path):
        token = self.env.get("SUPABASE_ACCESS_TOKEN")
        if not token:
            raise Blocked("Management API token required")
        return request(API + path, {"Authorization": "Bearer " + token})

    def discover(self):
        self.ref = configured_ref(self.env)
        if self.env.get("SUPABASE_ACCESS_TOKEN"):
            projects = ([self.api("/projects/" + self.ref)] if self.ref else self.api("/projects"))
        else:
            code, out = self.run_cli("projects", "list", "--output", "json")
            if code:
                raise Blocked("no authenticated Supabase project available")
            try:
                projects = json.loads(out)
            except ValueError:
                raise Blocked("CLI project discovery unavailable") from None
        choices = []
        for item in projects:
            candidate = item.get("ref") or item.get("id", "")
            if (re.fullmatch(REF, candidate) and (not self.ref or self.ref == candidate)
                    and TEST_NAME.fullmatch(item.get("name", ""))):
                choices.append((candidate, item))
        if len(choices) != 1:
            raise Blocked("select a single isolated OlivePace test project")
        self.ref, info = choices[0]
        if info.get("status") != "ACTIVE_HEALTHY":
            raise Blocked("project is not active and healthy")
        self.slug = info.get("organization_slug", "")
        self.test_target = info["name"].lower() != "olivepace"
        self.verified = True
        return "active OlivePace target"

    def check_plan(self):
        if not re.fullmatch(r"[a-z0-9-]+", self.slug):
            raise Blocked("organization plan not verifiable")
        if self.api("/organizations/" + self.slug).get("plan") != "free":
            raise Blocked("requires a verified Free organization")
        self.free = True
        return "Free organization"

    def connectivity(self):
        ref = configured_ref(self.env)
        key = self.env.get(PUBLIC[1], "")
        if not ref or not self.env.get(PUBLIC[0]) or not valid_key(key):
            raise Blocked("missing public URL or publishable key")
        if self.ref and ref != self.ref:
            raise Failed("public/client project mismatch")
        settings = request(f"https://{ref}.supabase.co/auth/v1/settings", {"apikey": key})
        self.ref = ref
        self.providers = settings.get("external", {})
        self.public = True
        if not self.providers.get("email") or not self.providers.get("google"):
            raise Blocked("enable email and Google for the test project")
        return "email and Google advertised"

    def check_auth(self):
        data = self.api(f"/projects/{self.ref}/config/auth")
        missing = auth_requirements(data)
        # Store evidence of configuration changes, never sender credentials or OAuth secrets.
        def fingerprint(*keys):
            return digest(*(str(data.get(key, "")) for key in keys))
        redirects = [address.strip() for address in (data.get("uri_allow_list") or "").split(",")]
        self.auth = {"missing": missing, "expiry": data.get("mailer_otp_exp"),
                     "desktop": DESKTOP_CALLBACK in redirects,
                     "google": fingerprint("external_google_enabled", "external_google_client_id",
                                           "site_url", "uri_allow_list"),
                     "email": fingerprint("external_email_enabled", "mailer_autoconfirm", "mailer_otp_length",
                                         "mailer_templates_confirmation_content", "mailer_templates_magic_link_content",
                                         "smtp_host", "smtp_sender_name", "hook_send_email_enabled"),
                     "resend": data.get("smtp_max_frequency"), "limit": data.get("rate_limit_email_sent")}
        if missing:
            raise Blocked(", ".join(missing))
        return "templates, expiry, provider, callback and sender configured"

    def check_desktop_redirect(self):
        if not self.auth:
            raise Blocked("requires hosted redirect configuration access")
        if not self.auth["desktop"]:
            raise Blocked("review the desktop loopback redirect under Account setup in the README")
        return "desktop loopback rule present, sign-in still requires consent"

    def history(self):
        return pending_versions(local_versions(), self.api(f"/projects/{self.ref}/database/migrations"))

    def dry_run(self):
        pending = self.history()
        self.current = not pending
        code, _ = self.run_cli("db", "push", "--remote=" + self.ref, "--dry-run", database=True)
        if code:
            raise Blocked("CLI dry run failed, check database access and migration history")
        self.pending = pending
        self.plan = digest("migration-v1", self.ref, inputs("supabase/migrations/*.sql",
                           "supabase/config.toml"), *pending)
        return "pending " + (", ".join(pending) or "none")

    def migrate(self, checks: Checks, approval):
        previous = checks.values.get("Reviewed migration plan")
        checks.values["Reviewed migration plan"] = self.plan
        checks.save()
        if self.pending:
            if not self.test_target:
                raise Blocked("require an explicit OlivePace test project name before applying changes")
            if not (self.verified and self.free and self.plan and self.plan == previous and
                    self.plan[:16] == approval and configured_ref(self.env) == self.ref):
                raise Blocked("review snapshot and authorize --approve-migrations " + self.plan[:16])
            if self.history() != self.pending or self.plan != digest("migration-v1", self.ref,
                    inputs("supabase/migrations/*.sql", "supabase/config.toml"), *self.pending):
                raise Failed("migration plan changed")
            code, _ = self.run_cli("db", "push", "--remote=" + self.ref, "--yes", database=True)
            if code or self.history():
                raise Failed("migration not confirmed, inspect hosted history before retrying")
        self.ready = True
        return "hosted history matches local versions"

    def catalog(self):
        token = self.env.get("SUPABASE_ACCESS_TOKEN")
        if not token:
            raise Blocked("Management API token required for catalog inspection")
        query = (ROOT / "tests/database/readiness.sql").read_text(encoding="utf-8")
        rows = request(API + f"/projects/{self.ref}/database/query/read-only",
                       {"Authorization": "Bearer " + token, "Content-Type": "application/json"},
                       body=json.dumps({"query": query, "disable_statement_timeout": False}).encode())
        if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
            raise Blocked("unexpected catalog response, check read-only access")
        self.published = rows[0].get("realtime") is True
        required = ("private_rls", "profile_rls", "profile_trigger", "rpc_grants")
        if not all(rows[0].get(key) is True for key in required):
            raise Failed("hosted RLS, grants or profile trigger differ from expected schema")
        return "hosted RLS flags, grants and trigger"

    def anonymous(self):
        url = f"https://{self.ref}.supabase.co/rest/v1/"
        headers = {"apikey": self.env[PUBLIC[1]], "Content-Type": "application/json"}
        request(url + "profiles?select=user_id&limit=1", headers, deny=True)
        request(url + "rpc/olive_read", headers, body=b"{}", deny=True)
        request(url + "rpc/olive_read_v2", headers, body=b"{}", deny=True)
        request(url + "rpc/olive_read_v3", headers, body=b"{}", deny=True)
        request(url + "rpc/olive_read_v4", headers, body=b"{}", deny=True)
        return "anonymous profile and RPC access denied"

    def inspect(self, checks):
        checks.run("Supabase CLI", self.cli_check)
        found = checks.run("Supabase project", self.discover)
        checks.run("Hosted Auth connectivity", self.connectivity)
        if found:
            checks.run("Free-tier check", self.check_plan)
            checks.run("Hosted Auth configuration", self.check_auth)
            checks.run("Desktop OAuth allowlist", self.check_desktop_redirect)
        else:
            checks.report("Hosted Auth and plan inspection", "BLOCKED", "project access required")

    def database(self, checks, local_ok, approval):
        allowed = self.verified and self.free and local_ok
        dry = checks.run("Remote migration dry run", self.dry_run, ready=allowed,
                         prerequisite="validated migrations and verified Free target required")
        if dry:
            checks.run("Hosted migrations", lambda: self.migrate(checks, approval))
        elif self.current and allowed:
            # A CLI connectivity failure must not prevent independent Auth checks
            # when the Management API already confirmed the complete schema.
            self.ready = True
            self.plan = digest("migration-v1", self.ref, inputs("supabase/migrations/*.sql",
                               "supabase/config.toml"))
            checks.report("Hosted migrations", "PASS", "versions confirmed via Management API")
        # Only test known public endpoints. An anonymous denial alone never
        # authorizes a migration, test email, account write or membership test.
        anonymous = checks.run("Hosted anonymous isolation", self.anonymous, ready=self.public,
                               prerequisite="public client configuration required")
        if self.ready:
            catalog = checks.run("Hosted schema audit", self.catalog)
            if catalog:
                checks.report("Realtime publication", "PASS" if self.published else "BLOCKED",
                              "profiles updates" if self.published else "enable profiles on supabase_realtime")
            return catalog and anonymous
        return False
