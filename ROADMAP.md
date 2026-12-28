# OlivePace delivery roadmap

Mark a checkbox complete only after its acceptance check passes. Continue independent application work when a hosted service or external verification is pending. Record partial work and evidence in [Progress](PROGRESS.md). A preview is a test environment. Public launch is M8 and requires authorization. Use the [setup runner and approval checklist](SETUP.md) for outstanding provider and device checks.

[Requirements](PRD.md) · [Interface](DESIGN.md) · [Engineering](ARCHITECTURE.md) · [Schema](DATABASE.md)

## M1 — Foundation and sign-in

Covers A1 and the first U1 checks.

- [x] **M1.1 · Local shell.** Scaffold Next.js with TypeScript, Tailwind, npm and a lockfile. Preserve the specification files. Add a responsive sign-in view, local theme and language controls, and a protected Today route. Signed-out visitors return to sign-in. Keep both auth buttons clearly unavailable until connected. Add an environment example with placeholders, setup instructions and test scripts. Pass lint, type checking, unit tests, a production build and a browser smoke test of English and Arabic at phone and desktop sizes. No hosted account required.
- [ ] **M1.2 · Verified identity.** Add Supabase Auth, the profile migration and ownership tests. Implement email code, resend, expiry, Google, persistent sessions and sign-out. Verify that both methods return the same verified test user to one profile.
- [ ] **M1.3 · Preview and cost check.** Deploy an isolated preview. Test a non-team inbox and Google redirect on desktop and an installed phone app. Validate mail sender, auth redirects, hosting limits and a basic manifest, icons and offline shell. Record blockers explicitly.

## M2 — Focus and synchronization

Covers F1, F2, F3 and part of A2.

- [x] **M2.1** Implement the three timer modes with a fake clock. Test pause, resume, break cycles, early finish, overtime, target edits and reload at zero. Verify estimated finish time after a pause or edit and progress toward an optional daily focus target excluding breaks.
- [ ] **M2.2** Persist sessions, intervals and operation IDs. Run one session on two devices. Pause on one, finish on the other, then retry. Expect one record with identical totals.
- [x] **M2.3** Add activity profiles and categories, one-off overrides, [four timer styles and simple focus environments](DESIGN.md#focus-appearance), colors, backgrounds, optional ambient sounds, shortcuts, optional alerts, compact view and history editing. Confirm denied notification permission leaves the timer usable.

## M3 — Tasks and capture

Covers P1 and the task interactions in F3.

- [x] **M3.1** Deliver task and subtask editing, task categories, recurrence, ordering, dates, priorities and estimates. Regenerate the same day twice without duplicates.
- [x] **M3.2** Connect the focus queue, quick capture, manual logging and split sessions. Switch tasks mid-session and reconcile the minute totals. Completing a session leaves an unfinished task open.

## M4 — Habits and goals

Covers P2.

- [x] **M4.1** Add habit schedules, rest days, manual and linked check-ins. Test two sessions plus one manual check-in on a single day and a week spanning a time-zone offset change.
- [ ] **M4.2** Add goals, milestones and task links. Run the complete [portfolio journey](PRD.md#the-journey-that-must-work). Confirm a task can advance a habit before it advances a goal.

## M5 — Today and planning

Covers D1.

- [x] **M5.1** Ship Today, the Focus home preference and widget controls. Verify desktop and mobile layout preferences survive reopening without overwriting one another.
- [x] **M5.2** Add time blocking, calendar and mobile agenda. Test keyboard scheduling, overnight blocks and switching language mid-session.

## M6 — Reports

Covers I1.

- [x] **M6.1** Show active time by day, hour, task, task category and activity category, estimates versus actuals, a heatmap and habit and goal progress. Reconcile each breakdown including uncategorized time. Split time across local midnight. A 23:50–00:15 session contributes 10 and 15 minutes respectively.
- [x] **M6.2** Add weekly and monthly reviews. Verify charts against a small fixture, including an empty week. Distinguish time spent from self-rated quality. No AI provider required.

## M7 — Optional rewards

Covers G1. Keep rules configurable. Starting values below are proposals.

- [x] **M7.1** Add XP, levels, records, badges with achievement rarity levels (proposed Common, Rare, Epic and Legendary), streaks and dismissible challenges. Test one XP per active minute, 10 per completed task or habit day, 30 per weekly habit target, 50 per milestone and 100 per goal. A weekly reflection earns 20. Derive one level per 500 XP starting at level 1 and award 10 coins per level gained. Test repeated saves and corrections.
- [x] **M7.2** Ship one garden that grows with credited productivity activities, one nameable companion and a small cosmetic collection. Check companion reactions to focus, breaks and achievements in each reward setting. Test earning and spending coins once, hiding rewards and returning after a long absence. Keep all productivity functions accessible.

## M7a — Personalization and desktop

These four owner additions extend M2.3 and U1 without changing the accepted baseline. Keep each available without payments, XP or unlocks. **15 of 23 items accepted.** See [verification evidence](PROGRESS.md#personalization-and-desktop) for the local and hosted boundaries.

- [x] **M7.3 · Color themes (U2).** Verify nine free palettes including the OlivePace Classic default in three appearance modes with immediate previews, semantic contrast, bilingual layouts, startup persistence, backup and profile synchronization. Preserve custom layouts. Verify the original two independent Today stacks, theme-aware timer indicators and aligned live banners.
- [ ] **M7.4 · Sounds and notifications (F4).** Verify independent phase sounds and notification permissions, offline playback and preview, mute, volume, opt-in ticking, alert ownership, and duplicate suppression across tabs, reconnects and synchronized devices. Local browser checks passed. Confirm delivery on two signed-in devices with live Realtime.
- [x] **M7.5 · Floating timer (F5).** Verify three display modes, all three timers, resize, pause, resume, finish and non-destructive close in supported browser PiP and the fallback. Check elapsed time after backgrounding and one completion per session.
- [ ] **M7.6 · Desktop (D2).** Assess Tauri compatibility and share the frontend. Verify unsigned installation, an always-on-top timer, tray lifecycle, startup setting, shortcuts, native alerts, secure sign-in and shutdown on Windows. Provide Linux packaging and preserve macOS architectural compatibility. Record platform-specific blockers separately. [Unsigned EXE, AppImage and Debian packages](DESKTOP.md) passed archive checks. Native installation and OS behavior remain open.

## M8 — Release verification

Completes A2 and U1. Test offline writes in each earlier milestone as they land.

- [ ] **M8.1** Verify install, updates, offline restart, reconnect, conflicts and account isolation across desktop and phone. Ship a CSV history export and versioned JSON backup and restore. Preview imports, remap ownership to the signed-in user and prevent duplicates. Test restore and confirmed account deletion using synthetic data.
- [x] **M8.2** Run the full test suite, accessibility and RTL review, slow-network checks and a migration rollback rehearsal. Resolve failures or record the affected release gate as blocked. [Local verification passed](PROGRESS.md#verification). Hosted access, device and manual release checks remain open under M1.2, M1.3, M2.2, M4.2, M8.1 and M8.3.
- [ ] **M8.3** The owner selected the [MIT License](LICENSE) for the source code. Confirm asset permissions, privacy notes, deployment instructions and free-plan limits. Deploy production when authorized. Retest login, data isolation and the two-device journey. Record the live URL and release revision.

**After launch.** Use real feedback before expanding the backlog. Revisit optional AI productivity analysis and summaries, personalized scheduling, task breakdown and weekly recommendations under the [consent and cost rules](PRD.md#release-boundaries). Consider deeper garden interactions, environmental effects and larger asset libraries separately.
