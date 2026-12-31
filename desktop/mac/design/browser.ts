import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const hasChrome = existsSync(chromePath);
const codes: Record<string, number> = {
  Backspace: 8, Tab: 9, Enter: 13, Escape: 27, " ": 32, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46,
};

// Presses real keys and clicks in headless Chrome over its debugging port.
export function driver() {
  let chrome: ChildProcess | undefined;
  let socket: WebSocket | undefined;
  let profile = "";
  let next = 0;
  let lifted: (data: unknown) => void = () => undefined;
  const pending = new Map<number, { done: (value: unknown) => void; fail: (error: Error) => void }>();

  function send<T>(method: string, params: Record<string, unknown> = {}) {
    const id = ++next;
    return new Promise<T>((done, fail) => {
      pending.set(id, { done: done as (value: unknown) => void, fail });
      socket!.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate<T>(expression: string) {
    const reply = await send<{ result: { value: T }; exceptionDetails?: { exception?: { description?: string } } }>(
      "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description);
    return reply.result.value;
  }
  async function until(expression: string) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate<boolean>(`!!(${expression})`).catch(() => false)) return;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`Never true: ${expression}`);
  }
  async function press(...keys: string[]) {
    for (const key of keys) {
      const event = { key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0) };
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...(key.length === 1 ? { text: key } : key === "Enter" ? { text: "\r" } : {}) });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    }
  }
  const type = (text: string) => send("Input.insertText", { text });
  const middle = (selector: string) => evaluate<[number, number]>(`(() => {
    const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  })()`);
  async function hover(selector: string) {
    const [x, y] = await middle(selector);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  }
  async function click(selector: string, button: "left" | "right" = "left") {
    const [x, y] = await middle(selector);
    for (const kind of ["mouseMoved", "mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", { type: kind, x, y, button: kind === "mouseMoved" ? "none" : button, clickCount: 1 });
  }
  // Picks something up with the mouse and drops it. "look" runs while it is held over the target.
  async function drag(from: string, to: string, look?: () => Promise<void>) {
    const [x, y] = await middle(from);
    await send("Input.setInterceptDrags", { enabled: true });
    const held = new Promise<unknown>((done) => { lifted = done; });
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    for (const step of [6, 14]) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + step, y, button: "left", buttons: 1 });
    const data = await Promise.race([held, new Promise((done) => setTimeout(done, 1000, null))]);
    if (data) {
      const [left, top] = await middle(to);
      for (const type of ["dragEnter", "dragOver"]) await send("Input.dispatchDragEvent", { type, x: left, y: top, data });
      await look?.();
      await send("Input.dispatchDragEvent", { type: "drop", x: left, y: top, data });
    }
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    await send("Input.setInterceptDrags", { enabled: false });
    return !!data;
  }
  async function start() {
    profile = await mkdtemp(join(tmpdir(), "olivepace-chrome-"));
    chrome = spawn(chromePath, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
      "--window-size=1180,760", "about:blank",
    ], { env: { ...process.env, TZ: "Africa/Cairo" }, stdio: "ignore" });
    let port = "";
    for (let i = 0; i < 200 && !port; i++) {
      port = (await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0]!;
      if (!port) await new Promise((done) => setTimeout(done, 50));
    }
    const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((reply) => reply.json()) as { type: string; webSocketDebuggerUrl: string }[];
    socket = new WebSocket(pages.find((page) => page.type === "page")!.webSocketDebuggerUrl);
    socket.addEventListener("message", (event) => {
      const reply = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: { data: unknown } };
      if (reply.method === "Input.dragIntercepted") lifted(reply.params!.data);
      const wait = reply.id ? pending.get(reply.id) : undefined;
      if (!wait) return;
      pending.delete(reply.id!);
      if (reply.error) wait.fail(new Error(reply.error.message));
      else wait.done(reply.result);
    });
    await new Promise((done) => socket!.addEventListener("open", done));
    // Otherwise a fresh page may not send focus events.
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 760, deviceScaleFactor: 1, mobile: false });
  }
  async function stop() {
    socket?.close();
    const ended = new Promise((done) => chrome ? chrome.once("exit", done) : done(null));
    chrome?.kill("SIGKILL");
    await ended;
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  return { send, evaluate, until, press, type, hover, click, drag, start, stop };
}
