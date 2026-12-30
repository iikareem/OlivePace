/// <reference lib="webworker" />
import { NetworkOnly, Serwist, type PrecacheEntry } from "serwist";
import { clientsReady } from "./lib/update-safety";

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

const scope = globalThis as unknown as ServiceWorkerGlobalScope;
let checking: Promise<void> | undefined;
scope.addEventListener("message", event => {
  if (event.data?.type !== "olivepace:activate" || !scope.registration.waiting) return;
  checking ??= clientsReady(() => scope.clients.matchAll({ type: "window", includeUncontrolled: true }))
    .then(async ready => { if (ready) await scope.skipWaiting(); })
    .finally(() => { checking = undefined; });
  event.waitUntil(checking);
});

worker.addEventListeners();
