# OlivePace

**Grow at your own pace.**

OlivePace is a free productivity PWA in development. [M1.1](ROADMAP.md#m1--foundation-and-sign-in) provides the local sign-in screen. Use the language button for English or Egyptian Arabic and the theme selector for System, Light or Dark. The browser remembers both choices in local preference cookies.

Both `/` and `/today` redirect to `/sign-in` on the server. Email entry and both sign-in methods are disabled. No credentials, account, network service or environment file are needed to run the shell. [`.env.example`](.env.example) documents placeholders for a later milestone.

## Run locally

Use Node.js 24 LTS (pinned to 24.16.0 in [`.nvmrc`](.nvmrc)) and npm 11. From the repository root, run

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). To serve a production build locally, stop the development server, then run `npm run build` and `npm start`.

## Verify

| Command | Check |
| --- | --- |
| `npm run lint` | ESLint with Next.js, React Hooks and TypeScript rules |
| `npm run typecheck` | Generate route types and check strict TypeScript |
| `npm test` | Run the Vitest preference tests |
| `npm run build` | Compile the production app |
| `npm run test:e2e` | Build, start a temporary loopback server and run headless Chromium tests |
| `npm audit` | Check the npm dependency tree for known advisories |

Only the browser tests require Python. With Python 3.12, create a virtual environment with `python -m venv .venv`. Activate it in PowerShell with `.\.venv\Scripts\Activate.ps1` or on macOS and Linux with `source .venv/bin/activate`. Then run

```sh
python -m pip install -r tests/e2e/requirements.txt
python -m playwright install chromium
npm run test:e2e
```

## Project notes

- [Progress](PROGRESS.md) records verified work and the next milestone. [Engineering decisions](ARCHITECTURE.md) cover the stack and account boundaries.
- `src/components/ui` adapts the [shadcn/ui](https://ui.shadcn.com/) button and input patterns. Icons come from [Lucide](https://lucide.dev/). The [Google mark](https://www.gstatic.com/images/branding/product/2x/googleg_48dp.png) identifies the Google option and follows [Google's sign-in branding guide](https://developers.google.com/identity/branding-guidelines).
- The OlivePace mark is an original SVG. The two grove illustrations were made for OlivePace with built-in image generation and exported as local WebP files. The project license and final asset review remain open before public release.
