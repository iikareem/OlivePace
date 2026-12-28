import { contextBridge, ipcRenderer } from "electron";
import type { DesktopHost, Shortcut } from "../../src/lib/desktop";

let flush: (() => Promise<void>) | undefined;
ipcRenderer.on("prepare-quit", () => {
  void Promise.resolve(flush?.()).then(() => ipcRenderer.send("confirm-quit"));
});

const host: DesktopHost = {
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
