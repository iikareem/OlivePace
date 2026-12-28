# OlivePace engineering decisions

One installable web app and a shared desktop client in this repository. Keep Masareef, its database, credentials and deployment separate. Introduce dependencies only when a milestone needs them.

[Data model](DATABASE.md) · [Release checks](ROADMAP.md) · [Interface](DESIGN.md)

## Stack and boundaries

| Area | Decision |
| --- | --- |
| Application | Next.js App Router, TypeScript and npm with one committed lockfile. Pin a compatible Node LTS and package versions in the first build. |
| UI | Tailwind CSS and accessible shadcn/ui components. Add Motion for optional transitions and Recharts for reports when needed. |
| Backend | Supabase Auth, PostgreSQL, SQL migrations, generated TypeScript types and Realtime. Use one auth system. No second identity store or ORM required. |
| Offline | Serwist for the installable shell and assets. IndexedDB for user-scoped records, pending changes and timer recovery. |
| Hosting | Vercel preview then production on the included subdomain. Confirm eligibility, limits and actual cost before release. |
| Testing | Vitest for pure logic, database tests against separate test users and reusable local Python Selenium scripts with headless Chrome or Edge for browser journeys. Follow [the testing strategy](AGENTS.md#working-rules). |

Proposed paths are `src/app` for routes, `src/features` for domain logic, `src/components/ui` for shared controls, `src/lib` for clients and sync, `supabase/migrations` for SQL and `tests/e2e` for journeys. Keep timer math independent of React and the network.

## Identity and access

- Without public Supabase configuration the sign-in actions remain unavailable. With configuration, the server checks a confirmed identity before rendering `/today`. The development-only `/preview` route uses separate browser storage and cannot grant account access. Production returns 404 on this route.
- First sign-in needs internet. Use Supabase's hosted Google provider and passwordless email. Configure the email template for a six-digit code, expiry and resend cooldown. Allow only configured callback URLs. Ask Google for basic identity scopes.
- Create one profile per verified auth ID. Test signing back in with the other method on the same verified address. Use the provider's verified linking flow. Never merge accounts based on text entered into a form.
- Use Supabase SSR with cookies and validate identity on protected server requests. Apply [ownership rules](DATABASE.md#ownership) to every data path. Keep privileged keys server-only and out of normal user requests.
- Document `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as placeholders. Configure Google credentials and mail delivery in provider settings. Redact emails, tokens, OTPs and task contents from logs.
- **Check email delivery in M1.** Supabase's default sender is limited to team members. Verify a no-cost SMTP sender or email hook with an authorized non-team inbox. If unavailable, flag public OTP as blocked. Keep testing locally and never mark public auth complete.

## One session across devices

1. Start writes a unique session ID, mode, phase, settings snapshot and server timestamp. A second online start returns the existing active session. Each mutation carries an operation ID and expected revision.
2. Compute elapsed time from stored active intervals and the running interval. Estimate server time from a fresh response. A local tick only redraws digits. Recalculate on visibility change, wake and reconnect.
3. Pause closes the running interval. Resume starts a new one. Switching tasks splits the interval. Changing the countdown target never changes elapsed time. Store seconds and round only for display.
4. At Pomodoro zero, offer break, overtime, finish or switch. Cap unconfirmed focus at the target. Explicit overtime can include the interval since zero after confirmation. Auto-start only when enabled and a client is awake. A conditional server update prevents two devices from advancing the same round. Never invent missed rounds after sleep.
5. Finish posts a single database transaction for session, time allocations, any linked habit credit and rewards. Task completion remains explicit. Count only completed focus rounds toward long breaks. Breaks earn no focus minutes.
6. Subscribe to authorized changes while active. Apply newer revisions only. After a gap, fetch the authoritative snapshot. Use the same pattern for tasks, habits and goal progress. Notifications depend on permission and platform. Let users choose the alerting device. A closed or suspended app can miss an alarm.

For a running countdown, estimate the local finish time from the current instant plus remaining seconds. Recalculate on resume, target change and resync. Derive daily target progress and reports from the same active intervals, splitting them at local midnight. Group by task category or activity category separately so each view reconciles to total focus time.

## Offline and recovery

The production build bundles the Serwist worker after Next.js emits its static assets. The cache contains the public `/offline` shell, static chunks, icons, manifest and local grove scenes. An update waits until open tabs close. Development registers no worker.

The current implementation uses an account revision with field-level changes. Fresh reads can omit unchanged data. Stable operation IDs protect retries. Automatic timer transitions identify their predecessor, and recurring tasks match by template and occurrence. The client validates each pending change against newer server state before replay. A permanent rejection keeps the local draft for export, correction or confirmed replacement.

Precache public shell assets. Keep personalized HTML, auth routes and API responses out of shared caches. Bind offline storage to the last verified account on that device. Require reauthentication before uploading after expiry. Warn before sign-out if edits are pending, then clear account data on sign-out.

Queue each local mutation with its stable ID, owner, base revision and capture time. Replay in order per record. Retry transient failures with backoff. Preserve unsent edits and show Retry. A stale edit presents server and local versions for resolution. Reject silent overwrites. An offline timer is provisional. If sessions overlap, preserve both drafts and ask the user to reconcile before posting credit. Show Synced only after acknowledgement.

## M2.3 audit and extensions

The existing timer uses timestamps, a single workspace, automatic transitions and a two-second freshness window. Rain and brown noise already run locally. Notification permission and a device flag exist, but the original implementation has no phase sounds, volume, recipient election or delivery ledger. Preserve the clock and reuse its boundary and interval math. Use a single unlocked Web Audio context with synthesized effects, an owner-selected installation for new phases, and a durable per-boundary claim before delivery. Browser policies can suspend audio, timers or notifications. No alarm is guaranteed after sleep, suspension or quit. Never replay a stale alarm.

Resolve semantic palette tokens separately from color scheme. The SSR cookie, local boot preferences and account document share the same validated choices. A [Document PiP](https://developer.chrome.com/docs/web-platform/document-picture-in-picture) React portal, the in-page fallback and the desktop companion project the same clock. Windows send actions to the owning workspace and do not write sessions or rewards independently.

## Tauri 2 compatibility assessment

- [Tauri bundles client assets](https://v2.tauri.app/start/frontend/nextjs/). Next.js currently depends on request cookies, the session proxy, server guards, redirects and a server OAuth callback. A static export of this app would lose those boundaries. Preserve the Next web build, SSR and Serwist PWA. Bundle a small local client entry using the same React components, CSS, account controller and timer logic. No Node sidecar or second product is required.
- Verify desktop identity with Supabase before opening online. Use system-browser OAuth, PKCE and a short-lived loopback callback per [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252). Keep web cookies on web. Never embed a service-role key or grant remote pages native access. Keep native commands scoped to packaged windows and validate inputs. Reuse owner-scoped IndexedDB and queued sync for offline reopening.
- Build unsigned Windows NSIS and MSI on Windows with WebView2. Build Linux AppImage and Debian on Linux with WebKitGTK. Preserve macOS source compatibility and the PWA, without requiring Apple enrollment. Keep optional tray, startup and shortcuts per installation. Tauri is compatible with this split and remains the preferred host.

### Local Windows build constraint

This Windows installation has WebView2 but no MSVC build tools, Docker engine or WSL distribution. Windows Application Control rejected the downloaded GNU Rust Cargo executable (error 4551). The [official Windows Tauri build](https://v2.tauri.app/start/prerequisites/) requires a working Rust toolchain and Microsoft C++ build tools. Keep application control in force and do not depend on CI, a cloud Rust build or signing fees.

The [desktop builds](DESKTOP.md) include an isolated [Electron](https://www.electronjs.org/docs/latest/tutorial/security) fallback for environments without a working Tauri toolchain. Its prebuilt Chromium runtime increases download and disk size, and its release must receive security updates. It uses the same bundled React entry, typed host interface, PKCE flow, settings, account sync and floating controls. A fixed local origin serves the bundled files. The dashboard has a narrowly scoped preload. The companion receives display state and sends revision-checked intentions via BroadcastChannel. Windows uses an installed shortcut and matching [notification identity](https://www.electronjs.org/docs/latest/tutorial/notifications). Keep Node unavailable to renderers, enforce the sandbox and local origin, block remote navigation, and keep this build tooling out of the web deployment. Never substitute a remote dashboard or disable Windows protections.

## Delivery and cost

Use disposable test data in isolated environments. Never run preview migrations against production. Test Serwist with the chosen Next.js bundler in a production build. Introduce a rollback plan before the first migration. Monitor active users, mail volume, storage, egress, realtime connections and messages. Use no paid fallback. Disable optional work before risking core saves.

## Implementation references

- [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/nextjs) · [Email codes](https://supabase.com/docs/guides/auth/auth-email-passwordless) · [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) · [Identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking)
- [Realtime changes](https://supabase.com/docs/guides/realtime/postgres-changes) · [Supabase plan limits](https://supabase.com/pricing) · [Realtime quotas](https://supabase.com/docs/guides/realtime/pricing) · [Vercel Hobby](https://vercel.com/docs/plans/hobby)
- [Next.js PWA](https://nextjs.org/docs/app/guides/progressive-web-apps) · [Serwist setup](https://serwist.pages.dev/docs/next/getting-started) · [Page lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
