# OlivePace database blueprint

This is a migration plan. Create only the tables needed by the current [milestone](ROADMAP.md). The server owns shared state. The device keeps a scoped cache and unacknowledged changes.

The [local SQL migrations](supabase/migrations) implement the owner boundary and record relationships below. The authenticated API uses `olive_read`, `olive_commit` and `olive_delete_account`. Only an owner’s profile revision is used for Realtime refresh. The private tables retain ordered record payloads, key relationships and server revisions. Timed intervals use UTC epoch milliseconds for lossless browser round trips. Categories, dashboard layouts and reviews are read-only projections of those records. A transaction reconciles habit sources and the signed reward ledger on a save.

Run `npm test -- tests/database` for disposable PostgreSQL checks, including an interrupted migration and reapplication. Before hosted use, save a restorable snapshot and rehearse recovery in an isolated project.

## Ownership

Use Supabase `auth.users.id` as the account identity. Each private table carries a required `user_id`. Use UUID record IDs, UTC `timestamptz` timestamps, a server-managed revision on mutable records and an optional deletion timestamp for synced entities. Keep the user's IANA time zone and the local date used for each check-in. Avoid reclassifying past days when the user travels.

- Enable [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) and restrict grants before exposing tables. Authenticated readers see only `user_id = auth.uid()`. Apply ownership checks to both existing and new rows on writes. Deny anonymous access.
- Enforce a unique pair `(user_id, id)` on referenced records. Include both columns in child foreign keys so a user cannot link their task to another account's goal.
- Keep privileged mutations behind tightly scoped, authenticated database functions. Derive the actor from the session. Restrict execution, fix the search path and qualify relations if elevated privileges are needed.
- Publish only required changes. Prefer owner-visible tombstone updates for sync. Clear user data and local caches on confirmed account deletion.

## Appearance and sound preferences

M7.3–M7.5 extend the existing owner-scoped `olivepace.preferences.settings` document through the normal revisioned commit. The existing profile `theme` still means light, dark or system. Optional `palette`, `audio` and `alertDevice` fields preserve older backups. Keep device notification permission, OS integration and the recent delivery ledger local. Do not transfer an installation assignment or an enabled device alert through a backup. Store the selected recipient in each new timed phase. No remote DDL is required.

## Tables by milestone

| Phase | Relation | Important fields and constraints |
| --- | --- | --- |
| M1.2 | `profiles` | `user_id` primary key referencing Auth, display name, locale, time zone, theme, preferred home. Upsert once. Add optional daily focus target in positive seconds in M2. |
| M2 | `categories` | Owner, name and kind. Start with activity categories and add task categories in M3. |
| M2 | `focus_profiles` | Name, optional activity category, mode, focus and break durations, round count, transition flags, alerts, timer style, colors, background and optional ambient sound. One default per owner. |
| M2 | `sessions` | Mode, phase, status, target seconds, round, settings snapshot, running-since time, accumulated active seconds, start, finish, note, optional rating, source. |
| M2 | `session_intervals` | Session, sequence, started, ended, kind and optional activity category. Add optional task and task category in M3. Capture categories at allocation time. One open interval per session. |
| M2 | `sync_operations` | Unique `(user_id, operation_id)`, entity ID, accepted revision and result reference for safe retries. |
| M2 | `devices` | Installation ID, alert preference, last seen. Keep any push subscription private and revocable. |
| M3 | `tasks` | Optional parent and task category, title, state, priority, estimate, order, due time or date, recurrence template, occurrence date and completed time. |
| M3 | `inbox_items` | Quick capture text, optional source session and converted task. Convert once. |
| M4 | `habits` | Title, frequency, target days per week, schedule, rest days, start date, archived time. |
| M4 | `habit_checkins` | Habit, local date, manual flag. Unique per owner, habit and day. |
| M4 | `habit_sources` | Check-in and session. Unique pair. One day can have more than one contributing session. |
| M4 | `goals` and `milestones` | Goal title, target date and status. Each milestone belongs to a goal and carries order and completion time. |
| M4 | `task_habits` and `task_goals` | Unique owner-scoped links. Add an optional milestone reference consistent with its goal. |
| M5 | `time_blocks` and `dashboard_layouts` | Start, end, optional task and zone. Layout stores ordered widget IDs and sizes per owner and viewport class. |
| M6 | `reviews` | Week or month, local period start, reflection and next step. Compute metrics from underlying records. |
| M7 | `reward_events` | Source, rule key, signed XP and coin deltas, timestamp and unique award reference. Server writes only. |
| M7 | `inventory` and `garden_state` | Owned cosmetics, badge unlocks, garden placement, companion name, selected items and reward visibility. Derive growth from credited activity and rarity from badge rules. Reactions are transient. |

## Invariants and acceptance tests

1. **One live session.** A partial unique index on `sessions(user_id)` covers running, paused and awaiting-decision states, including breaks. Race two starts. Return the winner to both devices.
2. **One result per operation.** In one transaction check ownership, detect replays, compare the expected revision, apply changes and record the result. Reject incompatible stale operations. Retry a finish and verify a single set of effects.
3. **Accurate totals.** Disallow negative durations and overlapping intervals. Sum only focus intervals. Splits, including unassigned time, equal the session total. Preserve past allocations when a task is archived or recategorized. Include uncategorized time in each category breakdown. Derive finish estimates and daily totals without storing separate counters.
4. **Recurrence and habits.** Enforce one generated occurrence per template and scheduled date. Manual plus automatic check-ins count once. Removing one source preserves check-ins with another source or a manual flag.
5. **Progress.** Derive goal progress from completed milestones when present, otherwise from completed linked tasks. With neither, show manual status. Never double-count a task and its milestone.
6. **Rewards.** Commit credits once per source and rule. Adjust for corrected history without duplicating rewards on undo or replay. Inactivity, pauses and rest days never cost XP.
7. **Isolation.** With two test accounts, attempt cross-account reads, writes, links, realtime subscriptions and exports. Every attempt must reveal no other user's data. Test sign-out and subsequent login on a shared device.
