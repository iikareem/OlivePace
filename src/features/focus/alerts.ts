import { desktopHost } from "../../lib/desktop";
import { update } from "idb-keyval";
import type { Clock } from "./clock";
import type { SoundPreferences } from "./sounds";

export function phaseSound(clock: Clock, audio: SoundPreferences) {
  return audio[clock.phase === "focus" ? "focus" : clock.breakKind ?? "short"];
}

export function boundaryKey(clock: Clock, device: string) {
  // The elected installation stays fixed through pauses and device changes.
  // Extending a completed timer creates a new target and therefore a new cue.
  if (!device || clock.alertDevice !== device || !clock.target || clock.since === null) return null;
  return device + "/" + clock.id + "/" + clock.target;
}

export async function claimBoundary(key: string) {
  let won = false;
  try {
    await update<string[]>("olivepace:delivered:v1", (keys = []) => {
      if (keys.includes(key)) return keys;
      won = true;
      return [...keys.slice(-63), key];
    });
    return won;
  } catch {
    // Without a transaction we cannot safely distinguish two open tabs.
    return false;
  }
}

export async function allowNotifications() {
  try {
    const host = desktopHost();
    if (host) return await host.permission();
    return "Notification" in window && (Notification.permission === "granted" ||
      (Notification.permission === "default" && await Notification.requestPermission() === "granted"));
  } catch {
    return false;
  }
}

export async function notify(body: string, tag: string) {
  const host = desktopHost();
  if (host) return host.notify(body).catch(() => {});
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  // Suppress platform audio so notifications are independent of the sound selection.
  const options = { body, tag, silent: true };
  try {
    new Notification("OlivePace", options);
  } catch {
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      await registration?.showNotification("OlivePace", options);
    } catch {
      // Permission or service worker support may change mid-session.
    }
  }
}
