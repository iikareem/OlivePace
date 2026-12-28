# OlivePace product requirements

**Grow at your own pace.**

OlivePace is a free, open-source productivity PWA for phones and desktop.

Help someone choose the next task, focus on it, and see progress toward a habit or goal without logging the same work twice. A person can use the app every day for free. A portfolio visitor gets the same product.

[Build order](ROADMAP.md) · [Interface](DESIGN.md) · [Current handoff](PROGRESS.md)

## The journey that must work

1. Sign in on a laptop and a phone. Set a goal to publish a portfolio and a habit to work on it three days a week.
2. Link “Write the project introduction” to both. Start a 25-minute Pomodoro on the laptop.
3. Pause from the phone after 10 minutes. Take five minutes away. Both devices show 15 minutes left when active and connected.
4. Finish the block and leave the task open. Save “Add the comparison image” as the next step.
5. History shows 25 focused minutes, one habit day and one session. The goal counts the task only when the user marks it complete.

## Release commitments

| ID | What a user can do |
| --- | --- |
| A1 | Sign in with a six-digit email code or Google. The first verified sign-in creates the profile. Return to the same account with no password or separate sign-up form. |
| A2 | Install on supported desktop and mobile browsers, work offline after sign-in, see sync status, recover after reopening, export data and delete the account. |
| F1 | Choose Pomodoro, Stopwatch or Flowtime. Start immediately with or without a task. Save global defaults, activity profiles and one-session overrides. Set an optional daily focus target and see an estimated finish time for timed sessions. |
| F2 | Pause, resume, adjust, switch tasks, skip breaks, extend, finish early or continue into overtime. Keep earned progress. Control the same session from another device. |
| F3 | Queue tasks, capture distracting thoughts, choose alerts and save a next step or optional rating. Edit or manually log history and split time between tasks. Choose an activity category and customize the [timer and focus environment](DESIGN.md#focus-appearance). |
| P1 | Create, edit, reorder, reschedule and complete tasks with subtasks, optional categories, priority, due dates, estimates and recurrence. See planned versus actual time. |
| P2 | Track daily or weekly habits, selected days and rest days. Check in manually or via a linked session. Set goals, milestones, dates and linked tasks. |
| D1 | Open Today by default or choose Focus as home. Show, hide, resize and reorder dashboard widgets. Schedule time blocks on a calendar. |
| I1 | Inspect focus trends by task and activity category, heatmaps, task estimates, habit consistency and goal progress. Review a week or month and open the records behind a chart. |
| G1 | Choose Off, Minimal (default) or Full rewards. Earn XP, levels, coins and achievement badges with rarity levels. See personal records and optional challenges. Grow a small Zen Garden through focus, tasks, habits and goals. A companion can react to focus, breaks and achievements. |
| U1 | Use English or Egyptian Arabic, light or dark themes, a keyboard or touch. All primary workflows work in either reading direction. |

## Additional release commitments

- **U2 · Color and appearance.** Offer OlivePace Classic by default, plus Olive, Ocean, Lavender, Sakura, Autumn, Sand, Graphite and Mint. Each supports System, Light and Dark. Settings previews update immediately. Remember the choice before first paint, offline and across signed-in devices. Keep existing palette choices and dashboard arrangements. All palettes and sounds are free and independent of garden rewards.
- **F4 · Alerts.** Choose Zen Bell, Soft Chime, Crystal, Wooden Block, Classic Alarm, Digital Beep or Silent separately for focus, short breaks and long breaks. Provide offline previews, volume, global sound mute and opt-in ticking. Notifications are independent and optional. Nominate one alerting device and prevent repeats after reload or reconnect. Explain permission, background and sleep limits.
- **F5 · Floating timer.** Show the same Pomodoro, Stopwatch or Flowtime in a resizable Document Picture-in-Picture window where available, an in-app panel elsewhere, or a native always-on-top desktop window. Minimal shows time alone, Compact adds progress and controls, Expanded includes the task. Pause, resume or finish once. Closing the panel leaves the session intact. Theme changes update the running timer and its indicators without changing the session.
- **D2 · Desktop.** Reuse the workspace in a Tauri 2 client. Prioritize Windows EXE and MSI, then Linux AppImage and Debian. Keep macOS and PWA support without paid signing. Offer tray status and restore, optional minimize-to-tray, login startup, configurable global shortcuts, notifications, hidden-window timing and orderly shutdown. Preserve the authenticated boundary and use the system browser for OAuth.

## Focus rules

| Mode | Behavior |
| --- | --- |
| Pomodoro | Default 25-minute focus, 5-minute short break and 15-minute long break after four completed rounds. Durations, round count and auto-start for each transition are configurable. |
| Stopwatch | Count active time upward until the user finishes. No scheduled break. |
| Flowtime | Count upward. On finish suggest an optional break. Initial rule to test is one minute per five active minutes, rounded up, capped at 20 minutes. |

Profile settings override global defaults. A one-off change affects only the active session. Never penalize a pause, prompt for a reason or count a break as work. Auto-start is off by default. See [timing rules](ARCHITECTURE.md#one-session-across-devices).

The daily target measures active focus time across sessions on the user's local day. Meeting or missing it never stops a session or costs progress. The finish estimate applies to the current countdown only. Hide it during pauses, open-ended sessions and overtime.

## Release boundaries

- Require an account. A local cache supports offline work. Show pending changes until the server confirms them.
- No paid API, subscription, asset, app registration, certificate, card, billing activation or automatic paid upgrade is required. Distribute unsigned builds with platform warnings where necessary.
- Target **$0 monthly operating cost** within provider limits. No required purchase, paid domain, app-store listing or paid AI service.
- Keep rewards cosmetic and optional. No strict mode, forced breaks, public rankings, paid advantages, companion neglect or lost XP for inactivity.
- Start with one garden and one nameable companion. Defer extensive collections, advanced animation, weather and seasonal environments.
- After launch, consider optional AI productivity analysis, personalized scheduling, task breakdown and weekly recommendations. Core reports and reviews use recorded facts. Any AI feature needs explicit consent, useful evidence and a separate cost check. It cannot delay release.
- License OlivePace source code under the [MIT License](LICENSE). Confirm final artwork, permissions, and release authorization before publishing the portfolio project publicly.
