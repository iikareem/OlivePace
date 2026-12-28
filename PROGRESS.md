# OlivePace handoff

**Grow at your own pace.** Updated 28 December 2026. The app is available in the [local development preview](http://127.0.0.1:3000/preview). Run it with [the README instructions](README.md#run-locally). Public deployment is not authorized.

## What works locally

- The documentation audit and M1.1 are complete. The bilingual workspace has Today, Focus, Plan, Habits, Goals, Insights, Garden and Settings. The local preview stores synthetic data separately. Production rejects its route.
- Pomodoro, Stopwatch and Flowtime support profiles, one-session settings, queueing, task switches, optional audio, alerts, shortcuts and history adjustments. Daily targets count active time. Today and Focus can be selected as home.
- Tasks, subtasks, repetition, calendar blocks, capture, linked habits, goals and milestones feed the reports. Weekly and monthly reviews, optional rewards, garden growth and the companion use recorded activity. AI remains deferred.
- The private app uses verified Supabase identity, PostgreSQL migrations, revision checks, IndexedDB recovery and a Serwist shell. CSV export, versioned JSON backup, confirmed replacement and account deletion are implemented. See [account setup](README.md#account-setup).

## Verification

The reviewed app baseline is `2d91285` on the local branch `m1.1-local-shell`. **13 of 19 items are accepted.** M8.2 completed the local release checks and recorded the external blockers below. No public deployment or hosted database change was performed.

`python scripts/finish_setup.py` reported **19 PASS, 0 FAIL, 8 BLOCKED** (exit 2). Matching input fingerprints resume previous passes. Live credentials, browser sessions and one-time codes are never stored in the checkpoint. The eight blocked checks cover six roadmap items.

| Check | Result |
| --- | --- |
| Strict TypeScript, lint, production build | PASS |
| Vitest | PASS, 54 tests across 11 files, including 9 disposable PostgreSQL tests |
| Time boundaries | PASS, local midnight split and a 23-hour day in America/New_York |
| Setup automation | PASS, 13 offline Python tests, dependency checks, Supabase CLI 3.8.0, ordered SQL validation, local write guard, secret exclusions and direct package notices |
| Browser journeys | PASS, local Python Selenium with headless Chrome. Three timers, reloading, profile and history edits, two-tab conflicts, task-to-habit-to-goal flow, overnight planning, reviews, preferences and restore |
| Layout | PASS, application routes at 320, 390, 768 and 1440 px across English and Egyptian Arabic, light and dark modes. Checked overflow, visible control labels and menu focus |
| Accessibility | PASS, automated axe checks across eight views in both languages, long and empty task lists, 2× equivalent reflow, keyboard timer and dialog focus return. Fixed habit names, Escape focus restoration and adjacent hourly chart targets |
| Local production PWA | PASS, Chrome installability, manifest and icon sizes, throttled startup, protected redirect, preview 404, waiting update activation, public asset cache and signed-out offline restart. No sample fixture markers in production client chunks |
| Database | PASS, synthetic ownership, stale edits, duplicate retries, cross-client timer totals, rewards, account deletion, rollback and reapplication. The read-only catalog check detected disabled RLS in a transaction and verified its recovery. Local publication metadata does not establish hosted Realtime delivery |
| npm audit | PASS, no reported vulnerabilities at this check |

Independent review identified stale open forms, rejected writes, overlapping automatic transitions, recurring tasks and shared sign-out risks. The fixes preserve non-conflicting edits, stop invalid retries, check each queued change after a merge, adopt the winning transition and check pending device data before clearing it. Historical browser tests are retained unrun under [the current strategy](AGENTS.md#working-rules).

## Next acceptance checks

Use the [single owner checklist](SETUP.md#one-owner-checklist) and [resume steps](SETUP.md#review-and-resume). The runner permits read-only inspection by default. It requires separate project-bound approval for a migration plan and for synthetic live writes.

1. **M1.2** is next. BLOCKED by the absence of an authenticated project and public app settings. Remote dry run, schema audit, email delivery, expiry, resend, Google callback, shared profile, session persistence and sign-out remain unverified.
2. **M1.3, M2.2 and M4.2** remain open. Published [free-plan limits](SETUP.md#external-acceptance-and-release) were reviewed. Actual quota, a non-team sender, protected preview access and hosting authorization remain unconfirmed. Repeat the full portfolio journey and reconnect tests on a real signed-in laptop and phone. Two browser tabs and disposable database clients cannot verify installed-device behavior or hosted Realtime.
3. **M8.1 and M8.3** remain BLOCKED on signed-in offline restart, phone install and updates, account switching and conflict recovery, physical restore and deletion checks, screen-reader and native Arabic review, production recovery planning, final asset and privacy approval, license choice and deployment authorization. The Google image matched its published source. Direct third-party notices are available. No billing was enabled.

Follow [the roadmap](ROADMAP.md) for acceptance criteria. Keep release gates open until their external checks pass.
