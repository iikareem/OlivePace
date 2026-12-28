# OlivePace handoff

**Grow at your own pace.** Updated 28 December 2026. The app is available in the [local development preview](http://127.0.0.1:3000/preview). Run it with [the README instructions](README.md#run-locally). Public deployment is not authorized.

## What works locally

- The documentation audit and M1.1 are complete. The bilingual workspace has Today, Focus, Plan, Habits, Goals, Insights, Garden and Settings. The local preview stores synthetic data separately. Production rejects its route.
- Pomodoro, Stopwatch and Flowtime support profiles, one-session settings, queueing, task switches, optional audio, alerts, shortcuts and history adjustments. Daily targets count active time. Today and Focus can be selected as home.
- Tasks, subtasks, repetition, calendar blocks, capture, linked habits, goals and milestones feed the reports. Weekly and monthly reviews, optional rewards, garden growth and the companion use recorded activity. AI remains deferred.
- The private app uses verified Supabase identity, PostgreSQL migrations, revision checks, IndexedDB recovery and a Serwist shell. CSV export, versioned JSON backup, confirmed replacement and account deletion are implemented. See [account setup](README.md#account-setup).

## Verification

The reviewed implementation is in `2d91285` on the local branch `m1.1-local-shell`. The branch remains local.

| Check | Result |
| --- | --- |
| Strict TypeScript, lint, production build | PASS |
| Vitest | PASS, 53 tests across 11 files, including 8 disposable PostgreSQL tests |
| Time boundaries | PASS, local midnight split and a 23-hour day in America/New_York |
| Browser journeys | PASS, local Python Selenium with headless Chrome. Three timers, reloading, profile and history edits, two-tab conflicts, task-to-habit-to-goal flow, overnight planning, reviews, preferences and restore |
| Layout | PASS, application routes at 320, 390, 768 and 1440 px across English and Egyptian Arabic, light and dark modes. Checked overflow, visible control labels and menu focus |
| Local production PWA | PASS, manifest, icons, throttled startup, protected redirect, preview 404, public asset cache and signed-out offline restart. No sample fixture markers in production client chunks |
| Database | PASS, synthetic ownership, stale edits, duplicate retries, cross-client timer totals, rewards, account deletion, rollback and reapplication |
| npm audit | PASS, no reported vulnerabilities at this check |

Independent review identified stale open forms, rejected writes, overlapping automatic transitions, recurring tasks and shared sign-out risks. The fixes preserve non-conflicting edits, stop invalid retries, check each queued change after a merge, adopt the winning transition and check pending device data before clearing it. Historical browser tests are retained unrun under [the current strategy](AGENTS.md#working-rules).

## Next acceptance checks

1. **M1.2** is the next gate. Supply an isolated Supabase project, configure the six-digit email template and Google provider, apply migrations, then verify both methods resolve to one profile. No live credentials, connected provider, mail sender or hosted project were available.
2. **M1.3, M2.2 and M4.2** remain open. Confirm free-plan limits and non-team email delivery. A hosted preview needs authorization. Repeat the full portfolio journey and reconnect tests on a real signed-in laptop and phone. Two browser tabs and disposable database clients cannot verify installed-device behavior or hosted Realtime.
3. **M8.1–M8.3** need signed-in offline restart, install and update checks on supported devices, shared-device account isolation, live provider verification, screen-reader and native Arabic review, production migration recovery, asset and privacy review, license choice, and explicit deployment authorization. No service was deployed and no billing was enabled.

Follow [the roadmap](ROADMAP.md) for acceptance criteria. Keep release gates open until their external checks pass.
