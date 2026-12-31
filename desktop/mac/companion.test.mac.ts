import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Data } from "@/features/workspace/model";
import { driver, hasChrome } from "./design/browser";
import { fixture, FIXTURE_NOW } from "./design/fixture";
import { serve } from "./design/serve";
import { panelTasks } from "./panel-host";
import { shortcutText } from "./panel";
import { dist, mac } from "./resolve";

describe("the panel's task list", () => {
  const data = fixture("en");
  const ids = (change: Partial<Data> = {}) => panelTasks({ ...data, ...change }, FIXTURE_NOW, "en").map((task) => task.id);

  it("holds open tasks for today with the selected one first", () => {
    expect(ids()).toEqual(["intro", "images", "notes"]);
    expect(ids({ selected: "notes" })).toEqual(["notes", "intro", "images"]);
    expect(ids({ selected: null })).toEqual(["intro", "images", "notes"]);
  });

  it("keeps a selected task that is not for today, and drops finished and archived ones", () => {
    expect(ids({ selected: "draft" })[0]).toBe("draft");
    expect(ids({ selected: "outline" })).toEqual(["intro", "images", "notes"]);
    expect(ids({ tasks: data.tasks.map((task) => task.id === "images" ? { ...task, archived: true } : task) })).toEqual(["intro", "notes"]);
  });

  it("stops at five and uses the Arabic names", () => {
    const tasks = Array.from({ length: 9 }, (_, index) => ({ ...data.tasks[0]!, id: `t${index}` }));
    expect(ids({ tasks, selected: "t8" })).toEqual(["t8", "t0", "t1", "t2", "t3"]);
    expect(panelTasks(data, FIXTURE_NOW, "ar-EG")[0]!.title).toBe("اكتب مقدمة المشروع");
  });

  it("writes a shortcut the way the Mac does", () => {
    expect(shortcutText("Control+Alt+Command+P")).toBe("⌃⌥⌘P");
    expect(shortcutText("Shift+Command+K")).toBe("⇧⌘K");
  });
});

// The real panel and floating timer pages in frames beside the real window, over the real channel.
describe.skipIf(!hasChrome)("the panel and the floating timer", () => {
  const out = join(dist, "preview-companion");
  const browser = driver();
  const { send, evaluate, until } = browser;
  let host: Awaited<ReturnType<typeof serve>>;
  const data = () => evaluate<Data>("window.harness.data()");
  const inside = <T>(view: string, expression: string) => evaluate<T>(`((window, document) => ${expression})(frames["${view}"], frames["${view}"].document)`);
  const text = (view: string) => inside<string>(view, "document.querySelector('main').innerText");
  const has = (view: string, words: string) => until(`frames["${view}"].document.querySelector("main")?.innerText.includes(${JSON.stringify(words)})`);
  const push = (view: string, name: string) => inside(view, `[...document.querySelectorAll("button")].find((button) => (button.getAttribute("aria-label") ?? button.innerText).trim() === ${JSON.stringify(name)}).click()`);
  const calls = (view: string) => inside<string[]>(view, "window.asked.calls");
  const pick = (view: string, id: string) => inside(view, `{
    window.asked.answers.push(${JSON.stringify(id)});
    document.querySelector("main").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  }`);
  async function load(query = "", main = true) {
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: `http://127.0.0.1:${host.port}/${main ? "index" : "blank"}.html#${query}` });
    if (main) await until("document.documentElement.dataset.ready && document.querySelector('.rail')");
    else await until("document.body");
  }
  async function open(view: string, first = "") {
    await evaluate(`{
      const frame = Object.assign(document.createElement("iframe"), { name: "${view}", width: 330, height: 420 });
      frame.style.cssText = "position:fixed;inset:0 auto auto 0;z-index:99";
      document.body.append(frame);
      ${first}
      frame.src = "${view}.html";
    }`);
    await until(`frames["${view}"].document.querySelector("main")`);
  }
  const type = (words: string) => inside("panel", `{
    const input = document.querySelector(".qa input");
    input.focus();
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(words)});
    input.setSelectionRange(${words.length}, ${words.length});
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  }`);
  const enter = () => inside("panel", `document.querySelector(".qa input").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))`);

  beforeAll(async () => {
    execFileSync("node", [join(mac, "design/compare.mjs"), "--build", out]);
    await writeFile(join(out, "blank.html"), "<!doctype html><title>Nobody answers</title><body></body>");
    host = await serve(out);
    await browser.start();
  }, 30_000);
  afterAll(async () => {
    await browser.stop();
    host?.server.close();
  });

  describe("panel", () => {
    beforeEach(() => load("state=idle"));

    it.each(["dial", "mini"])("opens and focuses Add from anywhere in %s", async style => {
      await open("panel", `window.previewStyle = ${JSON.stringify(style)}`);
      expect(await inside("panel", "!!document.querySelector('.qa')")).toBe(false);
      await inside("panel", "window.dispatchEvent(new window.Event('panel-add'))");
      await until("frames.panel.document.activeElement.matches('.qa input')");
    });

    it("keeps the running task when a different name is clicked in My day", async () => {
      await load("");
      await open("panel", 'window.previewStyle = "day"');
      await inside("panel", "document.querySelectorAll('.day-task')[1].click()");
      expect((await data()).clock?.taskId).toBe("intro");
    });

    it("draws the Focus scene on Scenery while the page is open", async () => {
      await load("screen=focus");
      await evaluate(`document.querySelector("[aria-label=Background]").click()`);
      await until("document.querySelector('#picker [data-id=nile]')");
      await evaluate(`document.querySelector("#picker [data-id=nile]").click()`);
      await until("document.querySelector('.focus')?.dataset.scene === 'nile'");
      await open("panel", 'window.previewStyle = "scenery"');
      await until("frames.panel.document.querySelector('.painting')?.dataset.scene === 'nile'");
      expect(await inside("panel", "document.querySelector('.painting')?.dataset.scene")).toBe("nile");
    });

    it("chooses a task, starts it and pauses it", async () => {
      await open("panel");
      expect(await text("panel")).toContain("Ready to focus");
      await inside("panel", `[...document.querySelectorAll(".li")][1].click()`);
      await until(`frames.panel.document.querySelector(".li[aria-pressed=true]").innerText.includes("Choose images")`);
      expect((await data()).selected).toBe("images");
      await push("panel", "Start focus");
      await has("panel", "Pause");
      expect((await data()).clock).toMatchObject({ phase: "focus", taskId: "images" });
      expect(await text("panel")).toContain("Choose images for the case study");
      await push("panel", "Pause");
      await has("panel", "Resume");
      expect((await data()).clock!.since).toBeNull();
      await push("panel", "Finish");
      await has("panel", "Ready to focus");
      expect((await data()).clock).toBeNull();
    });

    it("ignores a button drawn for a timer that has moved on, and redraws", async () => {
      await open("panel");
      await inside("panel", `{
        const port = new window.BroadcastChannel("olivepace:companion:v1");
        window.seen = [];
        port.onmessage = ({ data }) => window.seen.push(data);
        port.postMessage({ type: "command", revision: "idle:notes", value: "start" });
      }`);
      await until("frames.panel.seen.some((message) => message.type === 'snapshot')");
      expect((await data()).clock).toBeNull();
      expect(await inside("panel", "window.seen.find((message) => message.type === 'snapshot').view.revision")).toBe("idle:intro");
      expect(await text("panel")).toContain("Ready to focus");
    });

    it("runs a command once when it is pressed twice", async () => {
      await open("panel");
      await push("panel", "Start focus");
      await has("panel", "Pause");
      const first = (await data()).clock!.id;
      await inside("panel", `{
        const port = new window.BroadcastChannel("olivepace:companion:v1");
        for (let i = 0; i < 2; i++) port.postMessage({ type: "command", revision: "idle:intro", value: "start" });
      }`);
      await new Promise((done) => setTimeout(done, 150));
      expect((await data()).clock!.id).toBe(first);
      expect((await data()).history).toHaveLength(14);
    });

    it("restores an unfinished draft when the panel reopens and clears it after adding", async () => {
      const close = () => evaluate(`document.querySelector('iframe[name="panel"]').remove()`);
      const value = () => inside("panel", "document.querySelector('.qa input').value");
      await open("panel");
      await type("Call the printer tomorrow");
      await close();
      await open("panel");
      expect(await value()).toBe("Call the printer tomorrow");
      await enter();
      await has("panel", "Added: Call the printer");
      await close();
      await open("panel");
      expect(await value()).toBe("");
    });

    it("adds a task for today with the words it understood", async () => {
      await open("panel");
      expect(await inside("panel", "document.querySelectorAll('.chip').length")).toBe(0);
      await type("Call the printer 30m #Design !high");
      await until("frames.panel.document.querySelectorAll('.chip').length === 3");
      await enter();
      await has("panel", "Added: Call the printer");
      expect((await data()).tasks[0]).toMatchObject({ title: "Call the printer", date: "2026-12-31", minutes: 30, priority: 2, category: "Design" });
      expect(await inside("panel", "document.querySelector('.qa input').value")).toBe("");
      // The window offers to take it back.
      await until("document.querySelector('.toast')?.innerText.includes('Added: Call the printer')");
      await until("frames.panel.document.querySelector('.list').innerText.includes('Call the printer')");
    });

    it("keeps a removed word in the name", async () => {
      await open("panel");
      await type("Plan the walk 30m");
      await until("frames.panel.document.querySelector('[data-chip=minutes] .x')");
      await inside("panel", "document.querySelector('[data-chip=minutes] .x').click()");
      await until("!frames.panel.document.querySelector('.chip')");
      await enter();
      await has("panel", "Added");
      expect((await data()).tasks[0]).toMatchObject({ title: "Plan the walk 30m", minutes: 0 });
    });

    it("grows for a calendar and shrinks again", async () => {
      await open("panel");
      await type("Call the printer tomorrow");
      await until("frames.panel.document.querySelector('[data-chip=date] button')");
      const before = await inside<number>("panel", "window.asked.heights.at(-1)");
      expect(before).toBeLessThan(400);
      await inside("panel", "document.querySelector('[data-chip=date] button').click()");
      const calendarHeight = await inside<number>("panel", "document.querySelector(':popover-open').scrollHeight");
      await until(`frames.panel.asked.heights.at(-1) >= ${calendarHeight + 16}`);
      await inside("panel", "document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
      await until(`frames.panel.asked.heights.at(-1) === ${before}`);
      expect(await calls("panel")).toEqual([]);
    });

    it("closes with Esc and opens the app", async () => {
      await open("panel");
      await push("panel", "Open OlivePace");
      await inside("panel", "document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
      expect(await calls("panel")).toEqual(["open", "close"]);
    });

    it("is ready to type after Add from anywhere", async () => {
      await open("panel");
      expect(await inside("panel", "document.activeElement.tagName")).toBe("BODY");
      await inside("panel", "window.dispatchEvent(new window.Event('panel-add'))");
      expect(await inside("panel", "document.activeElement.matches('.qa input')")).toBe(true);
    });
  });

  describe("while the page is unloaded", () => {
    const kept = {
      locale: "en", theme: "light", palette: "classic", selected: "intro", mode: "pomodoro", minutes: 25,
      tasks: [{ id: "intro", title: "Write the project introduction" }, { id: "images", title: "Choose images for the case study" }],
    };
    const held = () => evaluate<string[]>("window.away.held").then((all) => all.map((text) => JSON.parse(text) as Record<string, unknown>));
    const app = <T>(expression: string) => evaluate<T>(`((window, document) => ${expression})(frames.app, frames.app.document)`);
    const saved = () => app<Data>("window.harness.data()");
    // The page comes back in a frame of its own, with what the native side kept for it.
    const wake = async (state = "idle", waiting?: object) => {
      await evaluate(`{
        window.waiting = ${waiting ? JSON.stringify(waiting) : `{ held: away.held[0] ? { event: "companion", value: away.held[0] } : null, draft: away.draft ?? null }`};
        window.away = undefined;
        const frame = Object.assign(document.createElement("iframe"), { name: "app", width: 1180, height: 760, src: "index.html#state=${state}" });
        document.body.append(frame);
      }`);
      await until("frames.app.document.documentElement.dataset.ready && frames.app.harness.calls.some(([name]) => name === 'ready')");
    };
    beforeEach(async () => {
      await load("", false);
      await evaluate(`{ localStorage.setItem("olivepace:desktop:v1", JSON.stringify({ tray: false, startup: false, toggle: "Control+Alt+Command+P", focus: "", floating: "" })); window.away = { kept: ${JSON.stringify(kept)}, held: [] }; }`);
    });

    it("draws the kept day and disables checks until the dashboard returns", async () => {
      await evaluate(`Object.assign(away.kept, { scene: "evening", day: { date: "2026-12-31", total: 1, done: 0, more: 0, tasks: [{ id: "intro", title: "Kept task", done: false, detail: "" }], habits: [] } })`);
      await open("panel", 'window.previewStyle = "day"');
      expect(await text("panel")).toContain("Kept task");
      expect(await inside("panel", 'document.querySelector("[role=checkbox]").disabled')).toBe(true);
      await wake();
      await until('frames.panel.document.querySelector("[role=checkbox]:enabled")');
    });

    it("draws a new Scenery picture from the kept snapshot after the page is gone", async () => {
      await evaluate(`Object.assign(away.kept, { scene: "nile" })`);
      await open("panel", 'window.previewStyle = "scenery"');
      expect(await inside("panel", "document.querySelector('.painting')?.dataset.scene")).toBe("nile");
      await wake("idle");
    });

    it("draws at once, and a start waits for the page and runs once", async () => {
      await open("panel");
      expect(await text("panel")).toContain("Ready to focus");
      expect(await text("panel")).toContain("Choose images for the case study");
      expect(await text("panel")).toContain("⌃⌥⌘P");
      await inside("panel", `[...document.querySelectorAll(".li")][1].click()`);
      await until("frames.panel.document.querySelector('.li[aria-pressed=true]').innerText.includes('Choose images')");
      await push("panel", "Start focus");
      await push("panel", "Start focus");
      expect(await held()).toEqual([{ type: "begin", revision: "idle:intro", taskId: "images", start: true }]);
      await wake();
      await has("panel", "Pause");
      const { clock, selected, history } = await saved();
      expect([clock!.taskId, selected, history.length]).toEqual(["images", "images", 14]);
      // From here on the panel talks to the page.
      await push("panel", "Pause");
      await has("panel", "Resume");
      expect((await saved()).clock!.id).toBe(clock!.id);
      expect(await app("window.harness.calls.filter(([name]) => name === 'refused')")).toEqual([]);
    });

    it("only chooses a task when that is all that was pressed", async () => {
      await open("panel");
      await inside("panel", `[...document.querySelectorAll(".li")][1].click()`);
      await until("away.held.length");
      await wake();
      await until("frames.app.harness.data().selected === 'images'");
      expect((await saved()).clock).toBeNull();
    });

    it("says so when the start no longer fits, and leaves a session from elsewhere alone", async () => {
      await open("panel");
      await push("panel", "Start focus");
      await until("away.held.length");
      await wake("free");
      await until("frames.app.harness.calls.some(([name]) => name === 'refused')");
      expect((await saved()).clock).toBeNull();
      await inside("panel", "window.dispatchEvent(new window.Event('panel-failed'))");
      await has("panel", "Couldn’t start. Try again.");
      await push("panel", "Start focus");
      await has("panel", "Pause");
      expect(await text("panel")).not.toContain("Couldn’t start");

      for (const waiting of [{ held: { event: "companion", value: JSON.stringify({ type: "begin", revision: "idle:intro", taskId: "intro", start: true }) }, draft: null },
        { held: { event: "shortcut", value: "toggle" }, draft: null }]) {
        await load("", false);
        await wake("busy", waiting);
        await new Promise((done) => setTimeout(done, 150));
        expect((await saved()).clock!.since).not.toBeNull();
        expect(await app("window.harness.calls.filter(([name]) => name === 'refused')")).toEqual([]);
      }
    });

    it("adds a typed task once, after the page is back", async () => {
      await open("panel");
      await type("Call the printer 30m");
      await enter();
      await until("away.held.length");
      expect(await inside("panel", "document.querySelector('.qa input').value")).toBe("Call the printer 30m");
      await wake();
      await has("panel", "Added: Call the printer");
      const { tasks } = await saved();
      expect(tasks.filter((task) => task.title === "Call the printer")).toHaveLength(1);
      expect(tasks[0]!.minutes).toBe(30);
      expect(await inside("panel", "document.querySelector('.qa input').value")).toBe("");
      await until("frames.app.harness.idle");
    });

    it("keeps typed text when a start takes its place, or the panel closes first", async () => {
      await open("panel");
      await type("Call the printer");
      await enter();
      await until("away.held.length");
      await push("panel", "Start focus");
      await until("away.held[0].includes('begin')");
      expect(await inside("panel", "document.querySelector('.qa input').value")).toBe("Call the printer");
      await evaluate(`document.querySelector('iframe[name="panel"]').remove()`);
      await wake();
      await until("frames.app.harness.data().clock");
      expect((await saved()).tasks.some((task) => task.title === "Call the printer")).toBe(false);
      await open("panel");
      expect(await inside("panel", "document.querySelector('.qa input').value")).toBe("Call the printer");
      // The page has to stay for it.
      await push("panel", "Finish");
      await until("!frames.app.harness.data().clock");
      expect(await app("window.harness.idle")).toBeNull();
    });

    it("gives up after ten seconds without losing the text", async () => {
      await open("panel");
      await type("Call the printer");
      await enter();
      await until("away.held.length");
      await inside("panel", "window.dispatchEvent(new window.Event('panel-failed'))");
      await has("panel", "Couldn’t start. Try again.");
      expect(await inside("panel", "document.querySelector('.qa input').value")).toBe("Call the printer");
      await evaluate("void (away.held = [])");
      await enter();
      await until("away.held.length");
    });

    it("tells of a failure that opened the panel, and lets a session replace what was kept", async () => {
      await evaluate("void (away.failed = true)");
      await open("panel");
      await has("panel", "Couldn’t start. Try again.");
      await wake("busy", { held: null, draft: null });
      await has("panel", "Pause");
      expect(await inside("panel", "document.querySelectorAll('.qa input').length")).toBe(1);
    });

    it("starts once from the global shortcut, and passes the others on", async () => {
      await wake("idle", { held: { event: "shortcut", value: "toggle" }, draft: null });
      await until("frames.app.harness.data().clock");
      expect((await saved()).clock).toMatchObject({ phase: "focus", taskId: "intro" });
      await load("", false);
      await wake("idle", { held: { event: "shortcut", value: "focus" }, draft: null });
      await until("frames.app.location.hash === '#focus'");
      await load("", false);
      await wake("idle", { held: { event: "menu", value: "new" }, draft: null });
      await until("frames.app.document.querySelector('.adder')");
      expect((await saved()).clock).toBeNull();
    });
  });

  it("starts the break when time is up, or keeps going", async () => {
    await load("state=finished");
    await open("panel");
    expect(await text("panel")).toContain("25 minutes on Write the project introduction");
    expect(await text("panel")).toContain("Round 1 of 4 done");
    await push("panel", "Start 5 min break");
    await has("panel", "Skip break");
    expect((await data()).clock!.phase).toBe("break");
    expect((await data()).rounds).toBe(1);
    await load("state=finished");
    await open("panel");
    await push("panel", "Keep going");
    await has("panel", "Overtime");
    expect((await data()).clock).toMatchObject({ overtime: true, target: null });
  });

  it("ends a finished break or starts the next focus from it", async () => {
    await load("state=breakover");
    await open("panel");
    expect(await text("panel")).toContain("Break is over");
    await push("panel", "Start focus");
    await has("panel", "Pause");
    expect((await data()).clock).toMatchObject({ phase: "focus", taskId: "intro" });
    await load("state=breakover");
    await open("panel");
    await push("panel", "End break");
    await has("panel", "Ready to focus");
    expect((await data()).clock).toBeNull();
  });

  it("asks to sign in, and shows a way in when nobody answers", async () => {
    await load("", false);
    await open("panel");
    expect(await text("panel")).toBe("OlivePace\nOpen OlivePace");
    await evaluate(`new BroadcastChannel("olivepace:companion:v1").postMessage({ type: "signedOut" })`);
    await has("panel", "Sign in to start");
    await push("panel", "Open OlivePace");
    expect(await calls("panel")).toEqual(["open"]);
  });

  it("takes Return again when no reply comes, and a late reply leaves newer text alone", async () => {
    await load("state=idle");
    const messages = await evaluate<object[]>(`new Promise((resolve) => {
      const port = new BroadcastChannel("olivepace:companion:v1");
      const seen = {};
      port.onmessage = ({ data }) => {
        seen[data.type] = data;
        if (seen.snapshot && seen.today) { port.close(); resolve([seen.snapshot, seen.today]); }
      };
      port.postMessage({ type: "ready" });
    })`);
    await load("", false);
    await evaluate(`{
      window.adds = [];
      window.port = new BroadcastChannel("olivepace:companion:v1");
      port.onmessage = ({ data }) => { if (data.type === "add") adds.push(data); };
    }`);
    await open("panel");
    const post = (message: object) => evaluate(`port.postMessage(${JSON.stringify(message)})`);
    for (const message of messages) await post(message);
    await until("frames.panel.document.querySelector('.qa input')");
    const value = () => inside("panel", "document.querySelector('.qa input').value");
    const adds = () => evaluate<{ id: number; text: string }[]>("adds");
    const reply = async (id: number, message: string) => {
      await post({ type: "added", saved: true, id, message });
      await has("panel", message);
    };

    await type("Call the printer");
    await enter();
    await until("adds.length === 1");
    await enter();
    await new Promise((done) => setTimeout(done, 200));
    expect(await adds()).toHaveLength(1);
    await new Promise((done) => setTimeout(done, 2000));
    expect(await value()).toBe("Call the printer");
    await type("Buy paper");
    await enter();
    await until("adds.length === 2");
    const [first, second] = await adds();
    expect(second!.text).toBe("Buy paper");
    await reply(first!.id, "Added: Call the printer");
    expect(await value()).toBe("Buy paper");
    // The newer one is still waiting for its own reply.
    await enter();
    await new Promise((done) => setTimeout(done, 200));
    expect(await adds()).toHaveLength(2);
    await reply(second!.id, "Added: Buy paper");
    expect(await value()).toBe("");
  });

  it("leaves the corners of the small windows clear", async () => {
    for (const view of ["panel", "floating"]) {
      await load("", view === "floating");
      await open(view);
      await evaluate(`{
        const frame = document.querySelector("iframe");
        document.body.replaceChildren(frame);
        document.documentElement.style.cssText = document.body.style.cssText = "background:#f00";
        frame.style.border = "0";
      }`);
      // Moving a frame loads it again.
      await until(`frames.${view}?.document.querySelector("#root")?.getBoundingClientRect().height > 40`);
      await evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
      const { data } = await send<{ data: string }>("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 330, height: 420, scale: 1 } });
      const { data: pixels, info } = await sharp(Buffer.from(data, "base64")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const at = (x: number, y: number) => [...pixels.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
      expect(at(0, 0)).toEqual([255, 0, 0]);
      expect(at(329, 419)).toEqual([255, 0, 0]);
      expect(at(165, 5)[1]).toBeGreaterThan(200);
    }
  });

  it("closes the floating timer from its corner in every size and leaves the session alone", async () => {
    await load();
    await open("floating");
    for (const size of ["compact", "minimal", "expanded"]) {
      if (size !== "compact") await pick("floating", size);
      await until(`frames.floating.document.querySelector('main').dataset.display === '${size}'`);
      await inside("floating", "{ window.asked.calls.length = 0; const x = document.querySelector('.shut'); x.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); x.click(); }");
      expect(await calls("floating")).toEqual(["close"]);
    }
    expect((await data()).clock).toMatchObject({ phase: "focus" });
  });

  it("changes the floating timer from its menu", async () => {
    await load();
    await open("floating");
    expect(await inside("floating", "document.querySelector('main').dataset.display")).toBe("compact");
    await pick("floating", "expanded");
    await until("frames.floating.document.querySelector('main').dataset.display === 'expanded'");
    expect((await data()).floatingDisplay).toBe("expanded");
    const items = await inside<{ id: string; checked?: boolean }[]>("floating", "window.asked.items[0]");
    expect(items.filter((item) => item.id).map((item) => item.id)).toEqual(["pause", "extend", "finish", "minimal", "compact", "expanded", "open", "close"]);
    expect(items.find((item) => item.checked)!.id).toBe("compact");
    await pick("floating", "pause");
    await has("floating", "Paused");
    await pick("floating", "close");
    await until("frames.floating.asked.calls.includes('close')");
    // Closing it leaves the session as it was.
    expect((await data()).clock).toMatchObject({ taskId: "intro", since: null });
  });

  it("moves from anywhere but its buttons", async () => {
    await load();
    await open("floating");
    const down = (selector: string, button = 0) => inside("floating",
      `document.querySelector("${selector}").dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, button: ${button} }))`);
    await down(".rd svg");
    await down(".big", 2);
    expect(await calls("floating")).toEqual([]);
    await down(".big");
    await down(".dial circle");
    expect(await calls("floating")).toEqual(["drag", "drag"]);
  });
});
