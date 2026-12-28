import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { DesktopHost, Shortcut } from "@/lib/desktop";

function subscribe<T>(event: string, receive: (value: T) => void) {
  const pending = listen<T>(event, ({ payload }) => receive(payload));
  return () => { void pending.then((off) => off()); };
}

const host: DesktopHost = {
  configure: (options, save, locale) => invoke("configure", { options, save, locale }),
  openTimer: (display, resizeOnly = false) => invoke("open_timer", { display, resizeOnly }),
  closeTimer: () => { void invoke("close_timer"); },
  status: (text) => { void invoke("timer_status", { text }); },
  onShortcut: (handle) => subscribe<Shortcut>("shortcut", handle),
  onQuit: (flush) => subscribe("prepare-quit", () => {
    void flush().then(() => invoke("confirm_quit"));
  }),
  permission: () => invoke("request_alerts"),
  notify: (message) => invoke("notify", { message }),
  callback: (project) => invoke("prepare_oauth", { project }),
  authorize: (url) => invoke("authorize", { url }),
  read: (key) => invoke("read_session", { key }),
  write: (key, value) => invoke("write_session", { key, value }),
};

window.oliveDesktop = Object.freeze(host);
