import {
  app, BrowserWindow, globalShortcut, ipcMain, Menu, Notification, protocol, session, shell, Tray,
} from "electron";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicKey } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { initialDesktop, shortcuts, validDesktop, type DesktopOptions } from "../../src/lib/desktop";
import { loopback } from "./authorization";
import { readSession, writeSession } from "./storage";
import { UpdateService } from "./update-service";
import { installedTarget } from "./updates";
import { spki } from "./update-key.json";
import metadata from "./package.json";

const appId = "app.olivepace.desktop";
const toastId = "{E6364549-332C-4505-BED3-13EF622B81B6}";
const origin = "olivepace://app";
const ui = join(__dirname, "ui");
const extensions: Record<string, string> = {
  js: "text/javascript", html: "text/html", css: "text/css", svg: "image/svg+xml",
  png: "image/png", webp: "image/webp", txt: "text/plain",
};
const policy = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "frame-src 'none'", "form-action 'none'",
].join("; ");

let dashboard: BrowserWindow | null = null;
let timer: BrowserWindow | null = null;
let tray: Tray | null = null;
let previous = initialDesktop;
let quitting = false;
let exiting = false;
let auth: Awaited<ReturnType<typeof loopback>> | undefined;
let tooltip = "OlivePace";
let updates: UpdateService;

function startUpdates() {
  const target = installedTarget({
    official: process.env.OLIVEPACE_RELEASE_UPDATES === "1", packaged: app.isPackaged,
    platform: process.platform, arch: process.arch, exe: process.execPath,
    localAppData: process.env.LOCALAPPDATA, appDir: process.env.APPDIR, appImage: process.env.APPIMAGE,
  });
  updates = new UpdateService({
    target, version: app.getVersion(), appImage: process.env.APPIMAGE,
    folder: join(app.getPath("userData"), "updates"),
    key: createPublicKey({ key: Buffer.from(spki, "base64"), format: "der", type: "spki" }),
    previews: metadata.olivepaceChannel === "prerelease",
    changed: (state) => {
      if (dashboard && !dashboard.isDestroyed()) dashboard.webContents.send("update-change", state);
    },
    reveal: file => shell.showItemInFolder(file),
    applyWindows: async file => {
      const installer = spawn(file, ["/S", "/OLIVEPACEPID=" + process.pid], {
        detached: true, stdio: "ignore", windowsHide: true, shell: false,
      });
      await once(installer, "spawn");
      installer.unref();
    },
  });
  void updates.check();
  setInterval(() => { void updates.check(); }, 60 * 60_000).unref();
}

function restore() {
  if (!dashboard || dashboard.isDestroyed()) return;
  dashboard.restore();
  dashboard.show();
  dashboard.focus();
}

function openWindow(floating: boolean, width: number, height: number) {
  const page = origin + (floating ? "/floating.html" : "/index.html");
  const view = new BrowserWindow({
    width, height, useContentSize: true, title: "OlivePace", icon: join(ui, "icon-192.png"),
    show: false, alwaysOnTop: floating, resizable: true, autoHideMenuBar: true,
    minWidth: floating ? 210 : 360, minHeight: floating ? 112 : 520,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      devTools: false, webviewTag: false, backgroundThrottling: false,
      preload: floating ? undefined : join(__dirname, "preload.cjs"),
    },
  });
  view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  view.webContents.on("will-navigate", (event, url) => {
    if (url.split("#")[0] !== page) event.preventDefault();
  });
  view.webContents.on("will-redirect", (event) => event.preventDefault());
  view.webContents.on("will-attach-webview", (event) => event.preventDefault());
  view.webContents.on("render-process-gone", () => {
    if (!floating) timer?.destroy();
    if (!quitting && !view.isDestroyed()) view.reload();
  });
  view.once("ready-to-show", () => view.show());
  void view.loadURL(page);
  return view;
}

function requestExit() {
  if (quitting) return;
  quitting = true;
  let finishing = false;
  const finish = (safe = false) => {
    if (finishing) return;
    finishing = true;
    const done = () => {
      exiting = true;
      app.quit();
    };
    if (updates) void updates.quit(safe && !auth).finally(done);
    else done();
  };
  if (!dashboard || dashboard.isDestroyed()) return finish();
  ipcMain.once("confirm-quit", (event, safe) => { if (trusted(event)) finish(safe === true); });
  dashboard.webContents.send("prepare-quit");
  setTimeout(finish, 3000);
}

function setTray(enabled: boolean, arabic: boolean) {
  if (!enabled) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    tray = new Tray(join(ui, "icon-192.png"));
    tray.on("click", restore);
  }
  tray.setToolTip(tooltip);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: arabic ? "افتح أوليف بيس" : "Open OlivePace", click: restore },
    { label: arabic ? "المؤقت العايم" : "Floating timer",
      click: () => dashboard?.webContents.send("shortcut", "floating") },
    { type: "separator" },
    { label: arabic ? "خروج" : "Quit", click: requestExit },
  ]));
}

function register(options: DesktopOptions) {
  globalShortcut.unregisterAll();
  for (const name of shortcuts) {
    const shortcut = options[name];
    if (!shortcut) continue;
    if (!globalShortcut.register(shortcut, () => {
      if (name === "focus") restore();
      dashboard?.webContents.send("shortcut", name);
    })) throw new Error("Shortcut unavailable");
  }
}

function startup(save: boolean, enabled: boolean) {
  if (!app.isPackaged) {
    if (save && enabled) throw new Error("Install OlivePace first");
    return false;
  }
  if (process.platform !== "linux") {
    if (save) app.setLoginItemSettings({ openAtLogin: enabled, name: appId });
    return app.getLoginItemSettings().openAtLogin;
  }
  const directory = join(app.getPath("appData"), "autostart");
  const file = join(directory, "app.olivepace.desktop.desktop");
  if (save && enabled) {
    const path = process.env.APPIMAGE || process.execPath;
    if (!/^\/[\p{L}\p{N}_./()+ -]+$/u.test(path)) throw new Error("Invalid startup path");
    mkdirSync(directory, { recursive: true });
    writeFileSync(file, '[Desktop Entry]\nType=Application\nName=OlivePace\nExec="' + path + '"\n');
  } else if (save) rmSync(file, { force: true });
  return existsSync(file);
}

// Windows associates desktop notifications with the installed Start Menu
// shortcut. Only update a link that already points to this exact executable.
function notificationsAvailable() {
  if (!Notification.isSupported()) return false;
  if (process.platform !== "win32") return true;
  if (!app.isPackaged) return false;
  const link = join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "OlivePace.lnk");
  try {
    const current = shell.readShortcutLink(link);
    if (current.target.toLowerCase() !== process.execPath.toLowerCase()) return false;
    if (current.appUserModelId === appId && current.toastActivatorClsid?.toUpperCase() === toastId) return true;
    return shell.writeShortcutLink(link, "update", {
      target: process.execPath, appUserModelId: appId, toastActivatorClsid: toastId,
    });
  } catch {
    return false;
  }
}

function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return dashboard && !dashboard.isDestroyed() && event.sender === dashboard.webContents &&
    event.senderFrame === dashboard.webContents.mainFrame &&
    event.senderFrame.url.split("#")[0] === origin + "/index.html";
}

function handle<T extends unknown[]>(name: string, fn: (...args: T) => unknown) {
  ipcMain.handle(name, (event, ...args: T) => {
    if (!trusted(event)) throw new Error("Dashboard only");
    return fn(...args);
  });
}

function commands() {
  handle("update-state", () => updates.state);
  handle("updates-online", () => {
    if (updates.state.phase === "error") void updates.check();
  });
  handle("check-update", () => updates.check(true));
  handle("auto-update", (enabled: boolean) => updates.enable(enabled));
  handle("show-package", () => updates.showPackage());
  handle("configure", (options: DesktopOptions, save: boolean, locale: string) => {
    if (!validDesktop(options) || typeof save !== "boolean") throw new Error("Invalid settings");
    try {
      register(options);
      setTray(options.tray, locale === "ar-EG");
      const enabled = startup(save, options.startup);
      if (save && enabled !== options.startup) throw new Error("Startup preference unavailable");
      previous = { ...options, startup: enabled };
      return enabled;
    } catch {
      register(previous);
      setTray(previous.tray, locale === "ar-EG");
      throw new Error("Desktop setting unavailable");
    }
  });
  handle("open-timer", (display: string, resizeOnly: boolean) => {
    const [width, height] = display === "minimal" ? [220, 108]
      : display === "expanded" ? [330, 242] : [284, 174];
    if (!timer) {
      if (resizeOnly) return;
      timer = openWindow(true, width, height);
      timer.on("closed", () => { timer = null; });
    } else {
      timer.setContentSize(width, height);
      if (resizeOnly) return;
      timer.restore();
      timer.show();
      timer.focus();
    }
  });
  ipcMain.on("close-timer", (event) => { if (trusted(event)) timer?.close(); });
  ipcMain.on("timer-status", (event, text) => {
    if (trusted(event) && typeof text === "string" && text.length <= 120) {
      tooltip = text;
      tray?.setToolTip(text);
    }
  });
  handle("permission", notificationsAvailable);
  handle("notify", (body: string) => {
    if (typeof body !== "string" || body.length > 120 || !notificationsAvailable()) return;
    const toast = new Notification({ title: "OlivePace", body, silent: true });
    toast.on("click", restore);
    toast.show();
  });
  handle("read-session", readSession);
  handle("write-session", writeSession);
  handle("prepare-oauth", async (project: string) => {
    auth?.cancel();
    auth = await loopback(project);
    return auth.callback;
  });
  handle("authorize", async (url: string) => {
    const pending = auth;
    if (!pending) throw new Error("No pending authorization");
    try {
      return await pending.authorize(url, (target) => shell.openExternal(target));
    } finally {
      pending.cancel();
      if (pending === auth) auth = undefined;
      restore();
    }
  });
}

protocol.registerSchemesAsPrivileged([{
  scheme: "olivepace", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", restore);
  app.on("activate", restore);
  app.on("before-quit", (event) => {
    if (!exiting) {
      event.preventDefault();
      requestExit();
    }
  });
  app.on("will-quit", () => {
    auth?.cancel();
    tray?.destroy();
    globalShortcut.unregisterAll();
  });
  void app.whenReady().then(() => {
    if (process.platform === "win32") {
      app.setAppUserModelId(appId);
      app.setToastActivatorCLSID(toastId);
    }
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_web, _permission, reply) => reply(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    protocol.handle("olivepace", (request) => {
      const url = new URL(request.url);
      const file = url.pathname.slice(1);
      const mime = extensions[file.split(".").at(-1) ?? ""];
      if (request.method !== "GET" || url.host !== "app" || !/^[a-z0-9-]+\.[a-z]+$/.test(file) || !mime)
        return new Response(null, { status: 404 });
      try {
        return new Response(readFileSync(join(ui, file)), { headers: {
          "Content-Type": mime, "Content-Security-Policy": policy, "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        } });
      } catch { return new Response(null, { status: 404 }); }
    });
    startUpdates();
    commands();
    dashboard = openWindow(false, 1180, 800);
    dashboard.on("minimize", () => { if (tray) dashboard?.hide(); });
    dashboard.on("close", (event) => {
      if (!exiting) {
        event.preventDefault();
        requestExit();
      }
    });
    dashboard.webContents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace) timer?.destroy();
    });
  });
}
