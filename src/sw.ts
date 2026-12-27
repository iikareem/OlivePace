import { NetworkOnly, Serwist, type PrecacheEntry } from "serwist";

declare const PUBLIC_ASSETS: PrecacheEntry[];

// Only same-origin app navigations may fall back to the public, empty shell.
// Sign-in, callbacks, RSC requests, authorized HTML and RPCs never enter a cache.
const worker = new Serwist({
  cacheId: "olivepace",
  precacheEntries: PUBLIC_ASSETS,
  clientsClaim: true,
  skipWaiting: false,
  runtimeCaching: [
    {
      matcher: ({ url, request, sameOrigin }) =>
        sameOrigin && request.mode === "navigate" && (url.pathname === "/" || url.pathname === "/today"),
      handler: new NetworkOnly(),
    },
  ],
  fallbacks: { entries: [{ url: "/offline", matcher: ({ request }) => request.mode === "navigate" }] },
});

worker.addEventListeners();
