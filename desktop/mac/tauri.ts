import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { DesktopHost, Shortcut } from "@/lib/desktop";
import type { MacHost } from "./host";
import "./server";

const joining = new Set<Promise<unknown>>();
const receivers = new Map<string, (value: never) => void>();

function subscribe<T>(event: string, receive: (value: T) => void) {
  const pending = listen<T>(event, ({ payload }) => receive(payload));
  joining.add(pending);
  receivers.set(event, receive);
  return () => {
    if (receivers.get(event) === receive) receivers.delete(event);
    void pending.then((off) => off());
  };
}

const host: DesktopHost = {
  configure: (options, save) => invoke("configure", { options, save }),
  openTimer: (display, resizeOnly = false) => invoke("open_timer", { display, resizeOnly }),
  closeTimer: () => { void invoke("close_timer"); },
  // The menu bar item reads window.oliveMac.timer instead.
  status: () => undefined,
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

const mac: MacHost = {
  timer: (value) => { void invoke("mac_timer", { value }); },
  idle: (keep) => { void invoke("mac_idle", { keep }); },
  onSleep: (answer) => subscribe<{ turn: number; hidden: boolean; companion: boolean; saveMemory: boolean }>("sleep", ({ turn, ...facts }) => {
    void answer(facts).then((page) => page && invoke("mac_sleep", { turn, page }));
  }),
  // Not before every listener is known to the native side, or the next action would be lost.
  ready: () => Promise.all(joining).then(() => invoke("mac_ready")),
  replay: ({ event, value }) => receivers.get(event)?.(value as never),
  refused: () => { void invoke("mac_refused"); },
  popup: (items) => invoke("mac_popup", { items }),
  menu: (state) => { void invoke("mac_menu", { state }); },
  onMenu: (handle) => subscribe<string>("menu", handle),
  theme: (theme) => { void invoke("mac_theme", { theme }); },
  save: (name, contents) => invoke("mac_save", { name, contents }),
  record: (on) => invoke("mac_record", { on }),
  settings: () => invoke("mac_settings"),
  configure: (next) => invoke("mac_configure", { next }),
};

window.oliveDesktop = Object.freeze(host);
window.oliveMac = Object.freeze(mac);
