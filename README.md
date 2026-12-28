# OlivePace

**Grow at your own pace.**

OlivePace is a free productivity PWA in development. Choose English or Egyptian Arabic. Settings offers nine free palettes, starting with OlivePace Classic, with System, Light or Dark appearance. Local storage and cookies remember display preferences. Signed-in changes sync with the workspace. See [desktop builds and limitations](DESKTOP.md).

Use [the development workspace](http://127.0.0.1:3000/preview) for an interactive preview with isolated sample data. No account or environment file is required. Production builds reject `/preview`. Signed-out requests to `/today` redirect to `/sign-in`.

## Run locally

Use Node.js 24 LTS (pinned to 24.16.0 in [`.nvmrc`](.nvmrc)) and npm 11. From the repository root, run

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [Today with sample data](http://127.0.0.1:3000/preview). Pick a task or start a timer without one. Use Plan to schedule tasks, Focus to edit sessions, and Settings to change the dashboard or export a backup. The preview persists only in this browser under `olivepace:preview:v1`.

## Focus and appearance

In **Settings**, select a palette independently of the layout. Use **Restore default layout** to recover the two desktop stacks. Changing color or mode keeps the current timer running. Use the floating timer button on Today or Focus for Minimal, Compact or Expanded. Closing that window leaves the session running. Browsers without Document Picture-in-Picture show a resizable panel inside the app.

Use **Sounds & notifications** to preview the six synthesized cues or choose Silent per phase. Ticking starts off. Volume and global mute affect audio independently of notification permission. Select **Use this device** on the intended installation before the next phase. Only that installation can alert for that phase. Other installations stay quiet if the selected one goes offline. The selected device can still sound offline while the app is running. A browser gesture may be required to unlock audio. Background throttling, sleep, suspension, closed applications and OS settings can prevent alerts. Late cues are skipped.

## Account setup

The private workspace at `/today` requires a verified account. Without configuration, sign-in actions stay disabled. The preview never supplies an identity to the private workspace.

1. Follow the [setup and approval checklist](SETUP.md#one-owner-checklist) for an isolated Free Supabase project. Back up the target, review the [migrations](supabase/migrations) and the CLI dry run, then apply the approved plan through the runner. Keep migration history consistent. The disposable database tests rehearse rollback and reapplication.
2. Copy `.env.example` to `.env.local` and replace only the public URL and publishable key. Restart the server after changing either value. Keep service-role keys, provider secrets and sender credentials out of the app.
3. In the provider settings, configure a six-digit email code with expiry, resend limits and a verified sender. Enable Google with the Supabase callback and allow the exact app redirect, such as `http://127.0.0.1:3000/auth/callback`. Use the same hostname throughout the flow. Verify both methods reach one confirmed account.
4. To test installation locally, use `npm run build` and `npm start -- --hostname 127.0.0.1 --port 3100`. Service workers run in production builds. After a successful online sign-in, the last verified account can reopen offline on that device. Close all tabs to activate a waiting update.

## Data and privacy

Account records and pending edits are cached in IndexedDB per project and account. The worker caches only the public shell and assets. Sync uses the authenticated owner, a revision and retriable operation IDs. Download drafts before choosing a conflicting version or signing out with pending edits. Sign-out clears that account’s device cache. Confirmed account deletion removes the Auth user and associated records in the database. Copies exported to disk remain with the user.

The JSON backup is a versioned snapshot. Restore previews its contents, pauses the timer, and replaces the current workspace only after confirmation. The CSV export contains focus intervals. Neither export includes credentials. Keep exported files private.

## Verify

Run `python scripts/finish_setup.py` for [resumable setup verification](SETUP.md). Local checks work without provider credentials. The runner starts its own loopback servers when necessary, leaves a running development server alone and requires separate approvals for schema changes and synthetic test writes.

| Command | Check |
| --- | --- |
| `npm run lint` | ESLint with Next.js, React Hooks and TypeScript rules |
| `npm run typecheck` | Generate route types and check strict TypeScript |
| `npm test` | Run Vitest logic, synchronization and disposable PostgreSQL tests |
| `npm run build` | Compile the production app and Serwist worker |
| `npm run test:e2e` | Run the local preview smoke test with Python Selenium and headless Chrome |
| `npm run test:workspace` | Exercise linked tasks, timers, habits, goals, scheduling, reviews, two-tab conflicts, preferences and restore |
| `npm run test:layout` | Check English, Arabic, RTL, light and dark modes, widths and keyboard navigation |
| `python tests/e2e/identity.py` | Measure Classic, custom layouts, timer colors and the shared banner in both directions |
| `python tests/e2e/personalization.py` | Exercise appearance, offline sound, tab ownership, native browser PiP and fallback. Pass a case name for a targeted check |
| `python tests/e2e/alert_devices.py` | Test phase sounds, local consent and alert selection across two Chrome profiles with synthetic snapshot transfer |
| `python tests/e2e/accessibility.py` | Run local axe checks on the English and Egyptian Arabic workspaces |
| `python tests/e2e/reflow.py` | Check empty and long tasks, keyboard focus and 2× reflow |
| `npm run test:pwa` | After a build, check route guards, Chrome installability, waiting worker activation, throttled startup and offline fallback |
| `python -m unittest discover -s tests/setup` | Check offline setup and approval safeguards |
| `npm audit` | Check the npm dependency tree for known advisories |

For browser tests, keep `npm run dev` running. In a second terminal with Python 3.12 and Chrome installed, create a virtual environment with `python -m venv .venv`. Activate it in PowerShell with `.\.venv\Scripts\Activate.ps1` or on macOS and Linux with `source .venv/bin/activate`. Then run

```sh
python -m pip install -r tests/e2e/requirements.txt
npm run test:e2e
```

Set `OLIVEPACE_PORT` if the development server uses a different port. To run just one journey, use a command such as `npm run test:workspace -- portfolio`. The database tests use synthetic users in memory. No Supabase credentials are needed. Use targeted Vitest and Selenium checks during development. The original M1.1 browser suite is retained for reference only. Follow [AGENTS.md](AGENTS.md#working-rules) for the permanent testing strategy.

## Project notes

- [Progress](PROGRESS.md) records verified work and the next milestone. [Engineering decisions](ARCHITECTURE.md) cover the stack and account boundaries.
- `src/components/ui` adapts the [shadcn/ui](https://ui.shadcn.com/) button and input patterns. Icons come from [Lucide](https://lucide.dev/). The [Google mark](https://www.gstatic.com/images/branding/product/2x/googleg_48dp.png) identifies the Google option and follows [Google's sign-in branding guide](https://developers.google.com/identity/branding-guidelines).
- The OlivePace mark is an original SVG. The two grove illustrations were made for OlivePace with built-in image generation and exported as local WebP files. See the [third-party notices](public/third-party-notices.txt). The project license and final asset review remain open before public release.
