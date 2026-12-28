# OlivePace desktop

The desktop client packages the existing React workspace and timer. Next.js continues to serve the web app, session guards, callbacks and PWA. See the [compatibility assessment](ARCHITECTURE.md#tauri-2-compatibility-assessment).

## Using the desktop app

- Install only on a computer that permits unsigned applications. A Windows reputation warning, organizational application control or macOS Gatekeeper can prevent launch. Leave these protections enabled. The web app and PWA remain available.
- The desktop app requires a real account. Use the same two public client settings as the web app at build time or enter the project URL and publishable key at first launch. Follow [account setup](SETUP.md#one-owner-checklist) for test identities and redirects. Keep access tokens, database passwords and service keys out of the app.
- Google sign-in opens the system browser. Supabase sends an authorization code to a time-limited listener on `127.0.0.1` with a random port and path. The client exchanges it with the stored PKCE verifier. The listener closes after one response or a timeout. The Tauri host uses the system credential store. Electron encrypts session files with the OS and refuses plaintext storage on Linux.
- In Settings, turn on **Minimize to tray** or **Launch at login** only if desired. Set shortcuts for Focus, the floating timer and start/pause/resume. Combine two of Ctrl, Alt and Shift with a letter or digit. Use Backspace to clear. A shortcut already taken by another app may be unavailable.
- Open **Floating timer** from Focus. Its window stays above the dashboard and can be resized or closed independently. The dashboard owns the clock. Minimizing with the tray enabled keeps the dashboard alive. Use the tray to restore or quit. Quit allows up to three seconds for pending local writes. Queued updates can sync on the next connection if local storage is available.
- Desktop notifications require OS support and permission. Windows uses the installed Start Menu shortcut. Linux requires a desktop notification service, a supported system key store and a working Chromium sandbox. Tray menus, tooltips and shortcut support vary by environment. Closing the app, suspension or a sleeping computer can prevent timely cues. Elapsed time is recalculated on return. Missed cues are suppressed.

## Build from the repository root

Use Node 24 and npm 11. Run `npm ci` once in the root. The desktop toolchains have separate lockfiles. They are excluded from web deployment. No target uploads, signs or publishes artifacts.

### Tauri 2

Install the [free platform prerequisites](https://v2.tauri.app/start/prerequisites/). Windows needs Rust MSVC, Microsoft C++ Build Tools and WebView2. Linux needs WebKitGTK 4.1, tray and key store libraries. On macOS use Xcode command-line tools and a local unsigned app bundle. No Apple membership is required for the PWA.

```sh
npm ci --prefix desktop
npm --prefix desktop run check
npm --prefix desktop run assets
npm --prefix desktop run tauri -- --bundles nsis,msi
```

On Linux choose `--bundles appimage,deb`. For a local macOS build choose `--bundles app`. Look under `src-tauri/target/release/bundle/`. This checkout has no verified Tauri binary.

### Electron fallback

The [isolated fallback](ARCHITECTURE.md#local-windows-build-constraint) uses the same dashboard, local assets and floating window with a sandboxed renderer. It has a larger runtime. Keep the pinned runtime and its security updates under review.

```sh
npm ci --prefix desktop/electron
npm --prefix desktop/electron run check
npm --prefix desktop/electron run package:win
```

The per-user NSIS installer is written to `artifacts/desktop/OlivePace-0.1.0-win-x64.exe`. A Windows machine with working MSI validation can use `npm --prefix desktop/electron run package:msi`. Preserve installer validation and organizational policy.

On Linux use `npm --prefix desktop/electron run package:linux`. For Windows-hosted Linux x64 builds with Python 3.12, use `npm --prefix desktop/electron run package:linux:cross`. This packs an Electron Linux stage with the checksum-pinned [AppImage runtime](https://github.com/electron-userland/electron-builder-binaries/releases/tag/appimage%401.0.3) and a Debian archive. The cross-builder supports this app's small directory tree and refuses larger metadata. It creates no setuid files. Use a distribution that supports unprivileged sandboxing. The [AppImage](https://docs.appimage.org/introduction/quickstart.html) may need its executable bit set after copying from Windows.

## Checks

- `python tests/e2e/desktop.py` checks both built renderers in headless Chrome using synthetic messages. Run the two `assets` scripts first.
- `python tests/desktop/verify_packages.py windows` verifies the NSIS checksum and compares decompressed payloads with staged files. For cross-built Linux packages install `PySquashfsImage==0.9.0` in the test virtual environment and run `python tests/desktop/verify_packages.py deb appimage`. Neither command executes the packages.
- Verify installation, account sign-in, tray hide/restore, active and paused timers in both windows, alerts, shortcuts, startup opt-in and opt-out, quit, offline restart and uninstall on a permitted physical test system. Use synthetic accounts and check that one timer completion produces one history record and reward. A successful archive check supplies no evidence of OS behavior.
