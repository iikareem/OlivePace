import { contextBridge, ipcRenderer } from "electron";
import type { DesktopHost, Shortcut } from "../../src/lib/desktop";
import type { UpdateState } from "../../src/lib/update-types";

let flush: (() => Promise<boolean>) | undefined;
window.addEventListener("online", () => { void ipcRenderer.invoke("updates-online").catch(() => {}); });
ipcRenderer.on("prepare-quit", () => {
  void Promise.resolve(flush ? flush() : navigator.onLine).then(
    safe => ipcRenderer.send("confirm-quit", safe),
    () => ipcRenderer.send("confirm-quit", false),
  );
});

const host: DesktopHost = {
  updates: {
    read: () => ipcRenderer.invoke("update-state"),
    check: () => ipcRenderer.invoke("check-update"),
    enable: (value) => ipcRenderer.invoke("auto-update", value),
    showPackage: () => ipcRenderer.invoke("show-package"),
    subscribe: (notify) => {
      const receive = (_event: Electron.IpcRendererEvent, state: UpdateState) => notify(state);
      ipcRenderer.on("update-change", receive);
      return () => { ipcRenderer.removeListener("update-change", receive); };
    },
  },
  configure: (options, save, locale) => ipcRenderer.invoke("configure", options, save, locale),
  openTimer: (display, resizeOnly = false) => ipcRenderer.invoke("open-timer", display, resizeOnly),
  closeTimer: () => ipcRenderer.send("close-timer"),
  status: (text) => ipcRenderer.send("timer-status", text),
  onShortcut: (handle) => {
    const receive = (_event: Electron.IpcRendererEvent, name: Shortcut) => handle(name);
    ipcRenderer.on("shortcut", receive);
    return () => { ipcRenderer.removeListener("shortcut", receive); };
  },
  onQuit: (handler) => {
    flush = handler;
    return () => { flush = undefined; };
  },
  permission: () => ipcRenderer.invoke("permission"),
  notify: (message) => ipcRenderer.invoke("notify", message),
  callback: (project) => ipcRenderer.invoke("prepare-oauth", project),
  authorize: (url) => ipcRenderer.invoke("authorize", url),
  read: (key) => ipcRenderer.invoke("read-session", key),
  write: (key, value) => ipcRenderer.invoke("write-session", key, value),
};
contextBridge.exposeInMainWorld("oliveDesktop", host);
