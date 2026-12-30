import type { Display } from "@/features/focus/companion-window";
import type { Locale } from "./preferences";
import type { UpdateHost } from "./update-types";

export const shortcuts = ["toggle", "focus", "floating"] as const;
export type Shortcut = (typeof shortcuts)[number];
export type DesktopOptions = Record<Shortcut, string> & { tray: boolean; startup: boolean };
export const initialDesktop: DesktopOptions = {
  tray: false, startup: false, toggle: "", focus: "", floating: "",
};

export function validDesktop(value: DesktopOptions) {
  if (typeof value?.tray !== "boolean" || typeof value?.startup !== "boolean") return false;
  const keys = shortcuts.map((name) => value[name]).filter((key) => key !== "");
  return keys.every((key) => typeof key === "string" &&
    /^(Control\+Alt|Control\+Shift|Alt\+Shift)\+[A-Z0-9]$/.test(key)) &&
    new Set(keys).size === keys.length;
}

// The packaged host owns OS privileges. No filesystem, command execution,
// arbitrary IPC or unrestricted URL opener is available to the React app.
export type DesktopHost = {
  updates?: UpdateHost;
  configure: (options: DesktopOptions, save: boolean, locale: Locale) => Promise<boolean>;
  openTimer: (display: Display, resizeOnly?: boolean) => Promise<void>;
  closeTimer: () => void;
  status: (text: string) => void;
  onShortcut: (handle: (name: Shortcut) => void) => () => void;
  onQuit: (flush: () => Promise<boolean>) => () => void;
  permission: () => Promise<boolean>;
  notify: (message: string) => Promise<void>;
  callback: (project: string) => Promise<string>;
  authorize: (url: string) => Promise<string>;
  read: (key: string) => Promise<string | null>;
  write: (key: string, value: string | null) => Promise<void>;
};

declare global {
  interface Window {
    oliveDesktop?: DesktopHost;
  }
}

export function desktopHost() {
  return typeof window !== "undefined" ? window.oliveDesktop : undefined;
}

export function navigate(path: "/today" | "/sign-in") {
  location.replace(desktopHost() ? "/index.html" : path);
}

const key = "olivepace:desktop:v1";
export function desktopOptions() {
  try {
    const loaded: DesktopOptions = JSON.parse(localStorage.getItem(key) ?? "null");
    if (validDesktop(loaded)) return loaded;
  } catch { /* Use inactive OS hooks by default. */ }
  return initialDesktop;
}

let trayLocale: Locale | undefined;
let settingsUnavailable = false;

export function desktopSettingsUnavailable() {
  return settingsUnavailable;
}

export async function restoreDesktop(locale: Locale) {
  if (!desktopHost() || locale === trayLocale) return;
  try {
    await configureDesktop(locale);
  } catch {
    // An unavailable shortcut must not lock the owner out of the app.
    settingsUnavailable = true;
  }
}

export async function configureDesktop(locale: Locale, next?: DesktopOptions) {
  const host = desktopHost();
  if (!host) return;
  const settings = next ?? desktopOptions();
  if (!validDesktop(settings)) throw new Error("Invalid shortcut");
  const startup = await host.configure(settings, !!next, locale);
  localStorage.setItem(key, JSON.stringify({ ...settings, startup }));
  trayLocale = locale;
  settingsUnavailable = false;
}
