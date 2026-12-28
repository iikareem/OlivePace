"""Resume OlivePace release verification. No remote writes without scoped approval."""
from __future__ import annotations

import argparse
import os
import subprocess
import sys

from setup_local import PYTHON, run_local
from setup_live import verify_bundle, verify_live
from setup_supabase import Project
from setup_support import Blocked, Checks, Failed, ROOT, inputs, settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--approve-migrations", metavar="PLAN",
                        help="After review and backup, apply only a matching previous dry run.")
    parser.add_argument("--approve-live", metavar="SCOPE",
                        help="Permit real OTP delivery and synthetic test writes on a verified Free project.")
    parser.add_argument("--google", action="store_true",
                        help="Verify consent manually in your own private window on the test origin.")
    parser.add_argument("--expiry", action="store_true",
                        help="Also wait for provider OTP expiry when longer than five minutes.")
    parser.add_argument("--full-journey", action="store_true",
                        help="Run the real 25-minute Pomodoro and five-minute pause across browsers.")
    args = parser.parse_args()
    os.chdir(ROOT)
    checks = Checks()
    env = settings()
    project = Project(env)
    project.inspect(checks)
    database_ok, build_ok, selenium = run_local(checks, env)
    probe = checks.run("Local browser write guard", verify_bundle, ready=build_ok and selenium,
                       stamp=inputs("tests/e2e/live-probe.ts", "tests/e2e/hosted.py", "package-lock.json",
                                    "scripts/setup_live.py"))
    safe = checks.results["Setup safety tests"] == "PASS"
    ready = project.database(checks, database_ok and safe, args.approve_migrations)
    if ready and build_ok and selenium and safe and probe:
        verify_live(project, checks, args)
    else:
        checks.report("Live OTP, Google and session persistence", "BLOCKED", "requires configured test project")
        checks.report("Live RLS, Realtime, timer and offline recovery", "BLOCKED", "requires signed-in sessions")
    report_manual_checks(checks, ROOT)
    return checks.summary()


def report_manual_checks(checks, root):
    # Public clones have no local acceptance record. A checked item only
    # suppresses a reminder and never creates a live PASS.
    path = root / "ROADMAP.md"
    roadmap = path.read_text(encoding="utf-8") if path.is_file() else ""
    if any(f"- [x] **{item}" not in roadmap for item in ("M1.3", "M2.2", "M4.2", "M8.1")):
        checks.report("Device acceptance", "BLOCKED", "protected preview, installed phone and desktop journey")
    missing_license = not any((root / name).is_file() for name in ("LICENSE", "LICENSE.md", "LICENSE.txt"))
    if missing_license or "- [x] **M8.3" not in roadmap:
        checks.report("Public release", "BLOCKED", ("license, " if missing_license else "") +
                      "asset and privacy approval, hosting and release verification")


if __name__ == "__main__":
    # Respect the project venv even when run from an unactivated terminal.
    if os.path.normcase(os.path.abspath(sys.executable)) != os.path.normcase(os.path.abspath(PYTHON)):
        sys.exit(subprocess.call([PYTHON, *sys.argv]))
    try:
        sys.exit(main())
    except (Failed, Blocked) as exc:
        print("BLOCKED" if isinstance(exc, Blocked) else "FAIL", " setup", str(exc))
        sys.exit(2 if isinstance(exc, Blocked) else 1)
    except KeyboardInterrupt:
        print("BLOCKED setup interrupted, completed checkpoints preserved")
        sys.exit(2)
    except Exception as exc:
        print("FAIL    setup", type(exc).__name__)
        sys.exit(1)
