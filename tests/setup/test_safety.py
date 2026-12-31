"""Offline setup guardrails. These are never evidence of hosted acceptance."""
import io
import json
import sys
import tempfile
import unittest
from types import SimpleNamespace
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from finish_setup import report_manual_checks
from setup_live import EVENTS, GOOGLE, ISOLATION, REDIRECT, SWITCH, authorization, live_stamps, verify_live
from setup_local import app_settings
from setup_supabase import CALLBACK, Project, auth_requirements, configured_ref, local_versions, pending_versions
from setup_support import Blocked, Checks, Failed, PUBLIC, child_env, digest

REF = "a" * 20
ENV = {PUBLIC[0]: f"https://{REF}.supabase.co", PUBLIC[1]: "sb_publishable_synthetic"}


class SetupTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.state = self.base / "setup.json"
        self.checks = Checks(self.state)

    def test_public_clone_has_no_manual_acceptance(self):
        (self.base / "LICENSE").write_text("MIT", encoding="utf-8")
        with redirect_stdout(io.StringIO()):
            report_manual_checks(self.checks, self.base)
        self.assertEqual(self.checks.results, {"Device acceptance": "BLOCKED", "Public release": "BLOCKED"})

    def test_local_acceptance_suppresses_only_recorded_reminders(self):
        records = ("M1.3", "M2.2", "M4.2", "M8.1")
        (self.base / "ROADMAP.md").write_text("\n".join(f"- [x] **{item}**" for item in records), encoding="utf-8")
        with redirect_stdout(io.StringIO()):
            report_manual_checks(self.checks, self.base)
        self.assertEqual(self.checks.results, {"Public release": "BLOCKED"})

    def test_resume_only_matching_passes(self):
        calls = []
        with redirect_stdout(io.StringIO()):
            for value in ("one", "one", "two"):
                Checks(self.state).run("test", lambda: calls.append(True), stamp=digest(value))
        self.assertEqual(len(calls), 2)
        self.assertEqual(json.loads(self.state.read_text())["passes"], {"test": digest("two")})

    def test_exception_text_never_leaks(self):
        def reject():
            raise ValueError("private provider data")
        stream = io.StringIO()
        with redirect_stdout(stream):
            self.assertFalse(self.checks.run("request", reject, stamp=digest("run")))
            self.assertEqual(self.checks.summary(), 1)
        self.assertNotIn("private", stream.getvalue())
        self.assertFalse(self.state.exists())

    def test_unsafe_public_settings(self):
        for url in ("http://localhost", ENV[PUBLIC[0]] + ".invalid", ENV[PUBLIC[0]] + "/auth"):
            with self.assertRaises(Blocked):
                configured_ref({PUBLIC[0]: url})
        with self.assertRaises(Failed):
            configured_ref({**ENV, "OLIVEPACE_PROJECT_REF": "b" * 20})
        with self.assertRaises(Blocked):
            app_settings({**ENV, PUBLIC[1]: "sb_secret_example"})
        with patch.dict("os.environ", {"SUPABASE_ACCESS_TOKEN": "example", "SUPABASE_YES": "true"}):
            self.assertFalse(child_env().keys() & {"SUPABASE_YES", "SUPABASE_ACCESS_TOKEN"})

    def test_ambiguous_or_unrelated_target_never_selected(self):
        project = Project({"SUPABASE_ACCESS_TOKEN": "example"})
        for names in (("Unrelated",), ("OlivePace-prod",), ("OlivePace-dev", "OlivePace-test")):
            projects = [{"ref": c * 20, "name": name, "status": "ACTIVE_HEALTHY"}
                        for c, name in zip("ab", names)]
            with patch.object(project, "api", return_value=projects), self.assertRaises(Blocked):
                project.discover()
            self.assertFalse(project.verified)

    def test_only_free_plan_allowed(self):
        project = Project(ENV)
        project.slug = "example"
        with patch.object(project, "api", return_value={"plan": "pro"}), self.assertRaises(Blocked):
            project.check_plan()
        self.assertFalse(project.free)

    def test_auth_settings_are_not_delivery(self):
        config = dict(external_email_enabled=True, mailer_autoconfirm=False, mailer_otp_length=6,
                      mailer_otp_exp=120, mailer_templates_confirmation_content="{{ .Token }}",
                      mailer_templates_magic_link_content="{{.Token}}", external_google_enabled=True,
                      uri_allow_list=CALLBACK, smtp_host="example.invalid")
        self.assertEqual(auth_requirements(config), [])
        self.assertEqual(len(auth_requirements({**config, "uri_allow_list": "*", "mailer_otp_length": 8,
                                               "smtp_host": None})), 3)

    def synthetic_project(self):
        project = Project({**ENV, "OLIVEPACE_TEST_EMAIL_A": "qa-a@example.invalid",
                           "OLIVEPACE_TEST_EMAIL_B": "qa-b@example.invalid"})
        project.ref = REF
        project.plan = digest("local")
        project.auth = dict(missing=[], email="a", google="b", expiry=120)
        project.providers = dict(email=True, google=True)
        project.verified = project.free = project.ready = project.public = project.test_target = project.published = True
        return project

    def test_live_approval_is_bound_to_both_accounts_and_project(self):
        project = self.synthetic_project()
        args = SimpleNamespace(approve_live=None)
        (self.base / ".next/static").mkdir(parents=True)
        (self.base / ".next/static/test.js").write_text(" ".join(ENV.values()))
        with patch("setup_live.ROOT", self.base), patch("sys.stdin.isatty", return_value=True):
            with self.assertRaises(Blocked):
                authorization(project, self.checks, args)
            args.approve_live = self.checks.values["Reviewed synthetic scope"][:16]
            self.assertEqual(authorization(project, self.checks, args), "qa-a@example.invalid")
            self.assertNotIn("qa-a", self.state.read_text())
            project.env["OLIVEPACE_TEST_EMAIL_B"] = "qa-c@example.invalid"
            with self.assertRaises(Blocked):
                authorization(project, self.checks, args)
            project.test_target = False
            with self.assertRaises(Blocked):
                authorization(project, self.checks, args)

    def test_disabled_google_never_reuses_a_stale_success(self):
        project = self.synthetic_project()
        self.checks.values = live_stamps(project)
        project.providers["google"] = False
        with redirect_stdout(io.StringIO()), patch("setup_live.authorization") as authorize:
            verify_live(project, self.checks, SimpleNamespace(full_journey=False, google=True, expiry=False))
            authorize.assert_not_called()
        for name in (GOOGLE, REDIRECT):
            self.assertEqual(self.checks.results[name], "BLOCKED")
        self.assertEqual(self.checks.results[ISOLATION], "PASS")
        self.assertEqual(self.checks.results[SWITCH], "PASS")

    def test_live_scope_stamps_change_only_for_relevant_provider(self):
        project = self.synthetic_project()
        before = live_stamps(project)
        project.auth["google"] = "changed"
        after = live_stamps(project)
        self.assertEqual({name for name in before if before[name] != after[name]}, {GOOGLE, REDIRECT})
        project.env["OLIVEPACE_TEST_EMAIL_B"] = "other@example.invalid"
        revised = live_stamps(project)
        self.assertEqual({name for name in after if after[name] != revised[name]}, {ISOLATION, SWITCH, EVENTS})

    def test_public_isolation_can_run_without_management_access(self):
        project = Project(ENV)
        checks = Checks(self.state)
        with patch("setup_supabase.request", return_value={"external": {"email": True, "google": True}}) as req, \
                redirect_stdout(io.StringIO()):
            project.connectivity()
            self.assertFalse(project.database(checks, True, None))
            self.assertEqual(checks.results["Hosted anonymous isolation"], "PASS")
            self.assertEqual(checks.results["Remote migration dry run"], "BLOCKED")
            self.assertEqual(
                [call.args[0].split("/rest/v1/")[-1] for call in req.call_args_list[1:]],
                ["profiles?select=user_id&limit=1", "rpc/olive_read", "rpc/olive_read_v2", "rpc/olive_read_v3", "rpc/olive_read_v4"],
            )
            for call in req.call_args_list[1:]:
                self.assertTrue(call.args[0].startswith(ENV[PUBLIC[0]] + "/rest/v1/"))
                self.assertTrue(call.kwargs["deny"])

    def test_desktop_redirects_are_checked_separately_from_web(self):
        project = Project(ENV)
        with patch.object(project, "api", return_value={"uri_allow_list": CALLBACK}):
            with self.assertRaises(Blocked):
                project.check_auth()
            with self.assertRaises(Blocked):
                project.check_desktop_redirect()
        allow = CALLBACK + ",http://127.0.0.1:*/auth/callback/*"
        with patch.object(project, "api", return_value={"uri_allow_list": allow}):
            with self.assertRaises(Blocked):
                project.check_auth()
            self.assertIn("loopback", project.check_desktop_redirect())

    def test_catalog_is_read_only_and_requires_all_protections(self):
        project = self.synthetic_project()
        project.env["SUPABASE_ACCESS_TOKEN"] = "synthetic"
        rows = [dict(profile_rls=True, private_rls=True, profile_trigger=True,
                     rpc_grants=True, realtime=False)]
        with patch("setup_supabase.request", return_value=rows) as request:
            project.catalog()
            self.assertFalse(project.published)
            self.assertTrue(request.call_args.args[0].endswith("/database/query/read-only"))
            rows[0]["private_rls"] = False
            with self.assertRaises(Failed):
                project.catalog()

    def test_version_drift_and_invalid_sql(self):
        self.assertEqual(pending_versions(["0001", "0002"], [{"version": "0001"}]), ["0002"])
        with self.assertRaises(Failed):
            pending_versions(["0001", "0002"], [{"version": "0002"}])
        (self.base / "0001_init.sql").write_text("begin; select 42;")
        with self.assertRaises(Failed):
            local_versions(self.base)

    def test_push_requires_previous_review_matching_ref_and_fresh_dry_run(self):
        project = Project(ENV)
        project.ref, project.verified, project.free, project.test_target = REF, True, True, True
        with patch.object(project, "run_cli", return_value=(0, "")) as cli, \
                patch.object(project, "history", return_value=["0004"]):
            project.dry_run()
            self.assertIn("--dry-run", cli.call_args.args)
            self.assertIn("--remote=" + REF, cli.call_args.args)
            for approval in (project.plan[:16], None, "wrong"):
                with self.assertRaises(Blocked):
                    project.migrate(self.checks, approval)
            project.env = {**ENV, PUBLIC[0]: "https://" + "b" * 20 + ".supabase.co"}
            with self.assertRaises(Blocked):
                project.migrate(self.checks, project.plan[:16])
            self.assertEqual(cli.call_count, 1)

    def test_history_changes_before_apply_fail_closed(self):
        project = Project(ENV)
        project.ref, project.verified, project.free, project.test_target = REF, True, True, True
        with patch.object(project, "run_cli", return_value=(0, "")) as cli, \
                patch.object(project, "history", side_effect=[["0004"], []]):
            project.dry_run()
            self.checks.values["Reviewed migration plan"] = project.plan
            with self.assertRaises(Failed):
                project.migrate(self.checks, project.plan[:16])
            self.assertEqual(cli.call_count, 1)
