"""Gate hosted Selenium checks on reviewed test identities, target and build."""
from __future__ import annotations

import json
import re
import sys
from contextlib import ExitStack

from setup_local import Loopback, app_settings, fingerprints
from setup_support import Blocked, Failed, PUBLIC, ROOT, command, digest, inputs
from setup_supabase import Project, configured_ref

OTP = "Live email OTP and persistent session"
EXPIRY = "Live OTP expiry and resend"
REDIRECT = "Live Google authorization redirect"
GOOGLE = "Live Google and OTP share one profile"
ISOLATION = "Live RLS and account isolation"
EVENTS = "Live cross-account Realtime isolation"
SWITCH = "Live shared-device account switch"
SIGNOUT = "Live sign-out and cache removal"
REALTIME = "Live Realtime in two Chrome sessions"
TIMER = "Live timer and portfolio links"
OFFLINE = "Live offline restart and conflict recovery"


def bundle_probe(env):
    # No generated test code is served or included in the production build.
    code, js = command(["node", "-e", """
        const result=require('esbuild').buildSync({entryPoints:['tests/e2e/live-probe.ts'],
          platform:'browser',format:'iife',globalName:'OliveTest',bundle:true,write:false,
          minify:true,define:{'process.env.NODE_ENV':JSON.stringify('production')}});
        process.stdout.write(result.outputFiles[0].text);
    """])
    if code or "var OliveTest=" not in js:
        raise Failed("could not bundle isolated live verification code")
    args = ",".join(json.dumps(env.get(key, "")) for key in PUBLIC)
    return ("if (window.top === window && location.origin === 'http://127.0.0.1:3100') {\n" +
            js + "\nOliveTest.install(" + args + ");\n}")


def verify_bundle():
    # Preflight the test observer in a real browser without a provider or a login.
    # The reserved .invalid domain cannot address any hosted project.
    sys.path.insert(0, str(ROOT / "tests/e2e"))
    from hosted import Session, require
    env = {PUBLIC[0]: "https://olivepace.invalid", PUBLIC[1]: "unconfigured"}
    script = bundle_probe(env)
    with ExitStack() as resources:
        server = Loopback(3100)
        resources.callback(server.stop)
        server.start()
        session = Session(Project(env), script, None, guard_only=True)
        resources.callback(session.d.quit)
        require(not session.probe("refusedWorkspace"), "unexpected observer initialization state")
        denied = session.d.execute_async_script("""
            const done=arguments[arguments.length-1];
            Promise.all(['olive_commit','olive_commit_v2','olive_commit_v3','olive_commit_v4'].map(name =>
              fetch('https://olivepace.invalid/rest/v1/rpc/'+name, {method:'POST',body:'{}'})
                .then(()=>false).catch(error=>error.message==='Test workspace protection')
            )).then(results=>done(results.every(Boolean)));
        """)
        require(denied and session.probe("refusedWorkspace"), "unverified test write was not blocked")
    return "local observer rejected an unverified write before network access"


def account(env, key):
    email = env.get("OLIVEPACE_TEST_EMAIL_" + key, "").strip().lower()
    if not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", email):
        raise Blocked("supply dedicated test inbox " + key)
    return email


def check_target(project):
    if not (project.verified and project.free and project.ready and project.public and project.auth
            and project.ref and project.ref == configured_ref(project.env)):
        raise Blocked("verified Free project with known Auth configuration required")
    if not project.test_target:
        raise Blocked("hosted writes require an explicitly named OlivePace test environment")
    if not project.providers.get("email") or set(project.auth["missing"]) - {
        "Google provider", "exact callback", "non-team mail sender"
    }:
        raise Blocked("configure email confirmation, OTP length, expiry and both templates")


def authorization(project, checks, args):
    check_target(project)
    primary = account(project.env, "A")
    secondary = project.env.get("OLIVEPACE_TEST_EMAIL_B", "").strip().lower()
    if secondary and primary == secondary:
        raise Blocked("use two different test addresses")
    public = app_settings(project.env)
    # Confirm the client bundle, not just the process, targets this exact project.
    assets = (ROOT / ".next/static").rglob("*.js")
    if not any(all(value.encode() in chunk for value in public.values())
               for chunk in (file.read_bytes() for file in assets)):
        raise Failed("production client is not bound to the approved project")
    scope = digest("live-v1", project.ref, primary, secondary, project.plan,
                   fingerprints(project.env)["Production build"],
                   inputs("tests/e2e/hosted.py", "tests/e2e/live-probe.ts", "tests/e2e/workspace.py",
                          "scripts/setup_*.py", "scripts/finish_setup.py"))
    previous = checks.values.get("Reviewed synthetic scope")
    checks.values["Reviewed synthetic scope"] = scope
    checks.save()
    if previous != scope or args.approve_live != scope[:16]:
        raise Blocked("authorize synthetic test writes with --approve-live " + scope[:16])
    if not sys.stdin.isatty():
        raise Blocked("interactive terminal required for OTP and consent")
    return primary


def live_stamps(project):
    env = project.env
    target = digest(project.ref, env.get(PUBLIC[1], ""), env.get("OLIVEPACE_TEST_EMAIL_A", "").lower(),
                    inputs("package-lock.json", "src/app/today/**/*", "src/app/sign-in/**/*"),
                    inputs("tests/e2e/hosted.py", "tests/e2e/live-probe.ts", "tests/e2e/workspace.py",
                           "scripts/setup_live.py"))
    auth = inputs("src/features/sign-in/**/*.tsx", "src/app/auth/**/*.ts", "src/lib/supabase/*.ts",
                  "src/proxy.ts", "supabase/migrations/0001*.sql", extra=target)
    email = digest(auth, project.auth["email"])
    google = digest(auth, project.auth["google"])
    sync = inputs("src/features/sync/**/*", "src/features/workspace/workspace.tsx",
                  "supabase/migrations/*.sql", extra=target)
    return {
        OTP: email, EXPIRY: digest(email, str(project.auth.get("expiry")), str(project.auth.get("resend"))),
        REDIRECT: google, GOOGLE: digest(google, email), SIGNOUT: digest(auth, sync),
        ISOLATION: digest(auth, sync, env.get("OLIVEPACE_TEST_EMAIL_B", "").lower()),
        SWITCH: digest(email, sync, env.get("OLIVEPACE_TEST_EMAIL_B", "").lower()),
        EVENTS: digest(auth, sync, env.get("OLIVEPACE_TEST_EMAIL_B", "").lower()),
        REALTIME: sync,
        TIMER: inputs("src/features/focus/**/*", "src/features/planning/tasks.tsx",
                      "src/features/progress/**/*", "src/features/workspace/*.ts", extra=sync),
        OFFLINE: inputs("src/sw.ts", "scripts/build-worker.mjs", "src/app/offline/**/*", extra=sync),
    }


def verify_live(project, checks, args):
    if not checks.run("Live prerequisites", lambda: check_target(project)):
        return
    google = bool(project.providers.get("google") and
                  not {"Google provider", "exact callback"}.intersection(project.auth["missing"]))
    stamps = live_stamps(project)
    if args.full_journey:
        stamps[TIMER] = digest(stamps[TIMER], "25m")
    elif checks.has(TIMER, digest(stamps[TIMER], "25m")):
        stamps[TIMER] = digest(stamps[TIMER], "25m")
    pending = set()
    for name, stamp in stamps.items():
        if name in (REALTIME, EVENTS, TIMER, OFFLINE) and not project.published:
            checks.report(name, "BLOCKED", "requires Realtime publication")
        elif name in (GOOGLE, REDIRECT) and not google:
            checks.report(name, "BLOCKED", "enable Google and allow the loopback callback")
        elif checks.has(name, stamp):
            checks.report(name, "PASS", "checkpoint")
        else:
            pending.add(name)
    if GOOGLE in pending and not args.google:
        checks.report(GOOGLE, "BLOCKED", "use --google for private-window consent")
        pending.remove(GOOGLE)
    for name in (ISOLATION, SWITCH, EVENTS):
        if name in pending and not project.env.get("OLIVEPACE_TEST_EMAIL_B"):
            checks.report(name, "BLOCKED", "requires a second test inbox")
            pending.remove(name)
    if EXPIRY in pending and project.auth["expiry"] > 300 and not args.expiry:
        checks.report(EXPIRY, "BLOCKED", "use --expiry to wait for a long OTP lifetime")
        pending.remove(EXPIRY)
    if not pending:
        return

    def check(name, fn, ready=True, reason="requires confirmed primary session"):
        if name not in pending:
            return True
        return checks.run(name, fn, stamp=stamps[name], ready=ready, prerequisite=reason)

    def exercise():
        primary = authorization(project, checks, args)
        sys.path.insert(0, str(ROOT / "tests/e2e"))
        from hosted import Delivery, Session, isolated, isolated_events, offline, realtime, timer, require
        server = Loopback(3100, env=app_settings(project.env))
        delivery = Delivery(project.auth)
        probe = bundle_probe(project.env)

        with ExitStack() as resources:
            resources.callback(server.stop)
            server.start()

            def browser():
                session = Session(project, probe, delivery)
                resources.callback(session.d.quit)
                return session

            def redirect():
                session = Session(project, probe, delivery)
                try:
                    session.google_redirect()
                finally:
                    session.d.quit()

            check(REDIRECT, redirect)
            if pending == {REDIRECT}:
                return
            first = browser()
            expiry = EXPIRY in pending and (delivery.expiry <= 300 or args.expiry) and delivery.remaining >= 2
            if expiry:
                verified = check(EXPIRY, lambda: first.otp("A", primary, True))
            else:
                check(EXPIRY, None, False, "needs two emails and short expiry or --expiry")
                if pending <= {EXPIRY, REDIRECT}:
                    return
                verified = checks.run("Primary session", lambda: first.otp("A", primary))
            valid = verified and bool(first.owner)
            check(OTP, lambda: "verified account after reload", valid)
            check(GOOGLE, first.google_proof, valid,
                  "requires --google, verified email and private-window consent")

            pair = pending & {REALTIME, TIMER, OFFLINE}
            second = None
            logged_in = False
            if pair and valid:
                second = browser()
                logged_in = checks.run("Independent session", lambda: second.otp("A", primary))
            active = bool(valid and logged_in and second and second.owner == first.owner)
            for name, operation in ((REALTIME, lambda: realtime(first, second)),
                                    (TIMER, lambda: timer(first, second, args.full_journey)),
                                    (OFFLINE, lambda: offline(first, second, server))):
                check(name, operation, active, "requires two verified sessions for A")

            # With a low email allowance RLS and a shared-device switch may need
            # separate runs. Never infer a successful switch on a clean profile.
            other = None
            if valid and pending & {ISOLATION, SWITCH, EVENTS}:
                if active:
                    other = second
                elif pending & {ISOLATION, EVENTS} and SWITCH in pending and delivery.remaining >= 2:
                    candidate = browser()
                    if checks.run("Switch source session", lambda: candidate.otp("A", primary)):
                        other = candidate
                elif not pending & {ISOLATION, EVENTS}:
                    other = first
                if other is None:
                    other = browser()
                old_owner = other.owner

                def login_other():
                    if old_owner:
                        require(old_owner == first.owner, "wrong account in switch source")
                        other.signout()
                    other.otp("B", account(project.env, "B"))

                logged_b = checks.run("Second account session", login_other)
                if old_owner and logged_b:
                    check(SWITCH, lambda: require(other.owner != old_owner and other.probe("cleared", old_owner),
                                                "previous account still stored on shared device"))
                else:
                    check(SWITCH, None, False, "requires A then B in one browser")
                concurrent = logged_b and other is not first
                secure = check(ISOLATION, lambda: isolated(first, other), concurrent,
                               "requires simultaneous A and B sessions")
                check(EVENTS, lambda: isolated_events(first, other), concurrent and secure,
                      "requires RLS-protected simultaneous A and B sessions")
                if logged_b:
                    checks.run("Second account sign-out", other.signout)

            if first is not other:
                check(SIGNOUT, first.signout, valid)
            elif SIGNOUT in pending:
                check(SIGNOUT, None, False, "requires a fresh session for A")
        return "approved synthetic checks attempted"

    checks.run("Hosted test authorization and setup", exercise)
    for name in stamps:
        if name not in checks.results:
            checks.report(name, "BLOCKED", "test prerequisites")
