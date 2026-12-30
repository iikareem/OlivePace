import type { UpdateState } from "@/lib/update-types";

const listeners = new Set<(state: UpdateState) => void>();
let snapshot: UpdateState = {
  version: process.env.NEXT_PUBLIC_OLIVEPACE_VERSION ?? "",
  phase: "idle",
  automatic: true,
};
let runCheck: (() => void) | undefined;
let workspaceReady: (() => boolean) | undefined;
const checkInterval = 15 * 60_000;

export function bindUpdateGuard(ready: () => boolean) {
  workspaceReady = ready;
  return () => { if (workspaceReady === ready) workspaceReady = undefined; };
}

export function listenForUpdates(listener: (state: UpdateState) => void) {
  listeners.add(listener);
  listener(snapshot);
  return () => { listeners.delete(listener); };
}

export function checkWebUpdate() {
  runCheck?.();
}

export function webStatus(phase: UpdateState["phase"]) {
  if (snapshot.phase === phase) return;
  snapshot = { ...snapshot, phase };
  for (const notify of listeners) notify(snapshot);
}

export function watchUpdates(registration: ServiceWorkerRegistration) {
  const workers = navigator.serviceWorker;
  const events = new AbortController();
  const { signal } = events;
  const drafts = new WeakSet<HTMLFormElement>();
  let controlled = !!workers.controller;
  let reload = false;
  let reloading = false;
  let checking = false;
  let lastCheck = Date.now();
  let quietAfter = 0;
  let retry: number | undefined;

  function safe() {
    if (!navigator.onLine || Date.now() < quietAfter) return false;
    if (document.querySelector("dialog[open], [aria-modal=true], input:focus, textarea:focus, [contenteditable=true]:focus")) return false;
    if (Array.from(document.forms).some(form => drafts.has(form))) return false;
    if (location.pathname === "/sign-in") {
      return !document.querySelector("fieldset:disabled, input[autocomplete='one-time-code']") &&
        !Array.from(document.querySelectorAll("input")).some(field => field.value);
    }
    return workspaceReady?.() === true;
  }

  function advance() {
    clearTimeout(retry);
    if (signal.aborted || reloading || (!reload && !registration.waiting)) return;
    webStatus("ready");
    if (safe()) {
      if (reload) {
        reloading = true;
        location.reload();
        return;
      }
      if (!controlled) return;
      // The waiting worker asks every tab before it replaces their controller.
      registration.waiting?.postMessage({ type: "olivepace:activate" });
    }
    retry = window.setTimeout(advance, 6000);
  }

  function observe() {
    const next = registration.installing;
    if (!next) return advance();
    if (controlled) webStatus("downloading");
    next.addEventListener("statechange", () => {
      if (next.state === "installed") advance();
      if (next.state === "redundant" && !registration.waiting) webStatus("error");
    }, { signal });
  }

  async function check() {
    if (signal.aborted || checking || reloading) return;
    if (reload || registration.waiting) return advance();
    if (!navigator.onLine) return webStatus("error");
    if (registration.installing) return;
    checking = true;
    lastCheck = Date.now();
    webStatus("checking");
    try {
      await registration.update();
      if (signal.aborted) return;
      if (registration.waiting) advance();
      else if (!registration.installing && !reload) webStatus("current");
    } catch {
      if (!signal.aborted) webStatus("error");
    } finally {
      checking = false;
    }
  }

  function wake() {
    if (document.hidden) return;
    if (reload || registration.waiting) advance();
    else if (Date.now() - lastCheck > 60_000) void check();
  }

  function input(event: Event) {
    const form = event.target instanceof Element && event.target.closest("form");
    if (form) drafts.add(form);
  }

  function submitted(event: Event) {
    if (event.target instanceof HTMLFormElement) drafts.delete(event.target);
  }

  function activity() {
    quietAfter = Date.now() + 20_000;
  }

  document.addEventListener("input", input, { signal, capture: true });
  document.addEventListener("change", input, { signal, capture: true });
  document.addEventListener("reset", submitted, { signal, capture: true });
  document.addEventListener("submit", submitted, { signal, capture: true });
  document.addEventListener("keydown", activity, { signal, capture: true });
  document.addEventListener("pointerdown", activity, { signal, capture: true });
  document.addEventListener("visibilitychange", wake, { signal });
  window.addEventListener("focus", wake, { signal });
  window.addEventListener("online", check, { signal });
  registration.addEventListener("updatefound", observe, { signal });
  workers.addEventListener("message", (event) => {
    if (event.source !== registration.waiting || event.data?.type !== "olivepace:can-update") return;
    event.ports[0]?.postMessage(safe());
  }, { signal });
  workers.addEventListener("controllerchange", () => {
    if (!workers.controller) return;
    if (controlled) {
      reload = true;
      advance();
    }
    controlled = true;
  }, { signal });

  runCheck = check;
  observe();
  const interval = window.setInterval(() => {
    if (navigator.onLine && !document.hidden) void check();
  }, checkInterval);
  return () => {
    events.abort();
    clearTimeout(retry);
    clearInterval(interval);
    if (runCheck === check) runCheck = undefined;
  };
}
