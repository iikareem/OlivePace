import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Data } from "@/features/workspace/model";
import { driver, hasChrome } from "../design/browser";
import { dist, mac } from "../resolve";
import { sceneIds, storeKey } from "./scenes";

const out = join(dist, "preview-scenes");

describe.skipIf(!hasChrome)("the Focus picker", { timeout: 20_000 }, () => {
  const browser = driver();
  const { send, evaluate, until, press, click, hover } = browser;
  const data = () => evaluate<Data>("window.harness.data()");
  const scene = () => evaluate<string>("document.querySelector('.focus')?.dataset.scene ?? ''");
  const stored = () => evaluate<string | null>(`localStorage.getItem(${JSON.stringify(storeKey)})`);
  async function load(query = "screen=focus") {
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: `${pathToFileURL(join(out, "index.html")).href}#${query}` });
    await until("document.documentElement.dataset.ready && document.querySelector('.rail')");
    if (await stored()) {
      await evaluate(`localStorage.removeItem(${JSON.stringify(storeKey)})`);
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `${pathToFileURL(join(out, "index.html")).href}#${query}` });
      await until("document.documentElement.dataset.ready && document.querySelector('.rail')");
    }
  }
  const openPicker = async () => {
    await click("[aria-label='Background'], [aria-label='الخلفية']");
    await until("document.querySelector('#picker:not([hidden])')");
  };

  async function openFrom(where: string) {
    if (where === "profile") {
      await click(".tools .cut + .rd");
      await evaluate("document.querySelector('.sheet [aria-label=Background]').scrollIntoView({block:'center'})");
      await click(".sheet [aria-label=Background]");
    } else await openPicker();
  }
  const tile = (id: string) => `#picker [data-id=${id}]`;
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const settled = (id: string) => until(`document.querySelectorAll('.backdrop .painting').length === 1 && document.querySelector('.focus').dataset.scene === ${JSON.stringify(id)}`);
  const trace = () => evaluate(`{
    const focus = document.querySelector('.focus');
    window.pictures = [];
    window.mismatches = [];
    window.loads = [];
    window.fades = [];
    focus.addEventListener("animationstart", event => {
      if (event.animationName === "paint") window.fades.push(event.target.dataset.scene);
    });
    const sample = () => {
      const layers = [...focus.querySelectorAll('.backdrop .painting')];
      const id = focus.dataset.scene;
      if (layers.length > 2 || layers.at(-1)?.dataset.scene !== id || focus.parentElement.dataset.scene !== id)
        window.mismatches.push([id, layers.map(el => el.dataset.scene)]);
      if (window.pictures.at(-1) !== id) window.pictures.push(id);
    };
    sample();
    new MutationObserver(sample).observe(focus.parentElement, {subtree:true, childList:true, attributes:true, attributeFilter:['data-scene','class','data-theme']});
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      window.loads.push(this.src.split('/').pop());
      return decode.call(this);
    };
  }`);
  async function order(...ids: string[]) {
    expect(await evaluate("window.pictures")).toEqual(ids);
    expect(await evaluate("window.mismatches")).toEqual([]);
  }

  it.each(["Focus", "profile"])("keeps the preview across a tile gap in %s", async (where) => {
    await load();
    await openFrom(where);
    await trace();
    await hover(tile("rain"));
    await settled("rain");
    const [x, y] = await evaluate<[number, number]>(`(() => {
      const rect = document.querySelector('[data-id=rain]').getBoundingClientRect();
      return [rect.right + 2, rect.top + rect.height / 2];
    })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await wait(75);
    await hover(tile("winter"));
    await settled("winter");
    await hover("#picker h2");
    await wait(75);
    expect.soft(await scene()).toBe("winter");
    await settled("morning");
    await order("morning", "rain", "winter", "morning");
  });

  it("loads only the last tile of a sweep and restores once on leaving the picker", async () => {
    await load();
    await openPicker();
    await trace();
    for (const id of sceneIds) await hover(tile(id));
    await settled("desert");
    expect(await evaluate("window.loads")).toEqual(["desert.webp"]);
    await hover("#page-title");
    await settled("morning");
    await order("morning", "desert", "morning");
  });

  it.each([false, true])("commits a tile once (already previewed %s)", async (previewed) => {
    await load();
    await openPicker();
    await trace();
    await hover(tile("nile"));
    if (previewed) await until("document.querySelector('.focus').dataset.scene === 'nile'");
    await click(tile("nile"));
    await until("!document.querySelector('#picker')");
    await settled("nile");
    await wait(250);
    await order("morning", "nile");
    expect(await evaluate("window.fades")).toEqual(["nile"]);
  });

  it.each(["Escape", "outside"])("cancels pending hover on %s", async (how) => {
    await load();
    await openPicker();
    await trace();
    await hover(tile("rain"));
    if (how === "Escape") await press("Escape");
    else await click("#page-title");
    await until("!document.querySelector('#picker')");
    await wait(350);
    await order("morning");
    expect(await evaluate("window.loads")).toEqual([]);
  });

  it.each(["Focus", "profile"])("keeps the previous preview and reports a failed image in %s", async (where) => {
    await load();
    await openFrom(where);
    await trace();
    await hover(tile("rain"));
    await settled("rain");
    await evaluate(`{ const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function () {
        return this.src.endsWith("/nile.webp") ? Promise.reject(new Error("no")) : decode.call(this);
      };
    }`);
    await hover(tile("nile"));
    await until("document.querySelector('#picker [role=status]')");
    await wait(250);
    await order("morning", "rain");
  });

  it("keeps the current text colours until the incoming picture is ready", async () => {
    await load();
    await openPicker();
    await trace();
    await evaluate("HTMLImageElement.prototype.decode = () => new Promise(done => {window.release = done})");
    await hover(tile("nile"));
    await until("window.release");
    expect(await evaluate("document.querySelector('.scene-page').dataset.theme")).toBe("light");
    await order("morning");
    await evaluate("window.release()");
    await settled("nile");
    expect(await evaluate("document.querySelector('.scene-page').dataset.theme")).toBe("dark");
    await order("morning", "nile");
  });

  it("drops an unfinished pick on Escape", async () => {
    await load();
    await openPicker();
    await trace();
    await evaluate("HTMLImageElement.prototype.decode = () => new Promise(done => {window.release = done})");
    await click(tile("rain"));
    await press("Escape");
    await evaluate("window.release()");
    await wait(300);
    expect(await stored()).toBeNull();
    await order("morning");
  });

  it("replaces an incoming picture without waiting for its fade to end", async () => {
    await load();
    await openPicker();
    await trace();
    await hover(tile("rain"));
    await until("document.querySelector('.focus').dataset.scene === 'rain'");
    await evaluate("document.querySelector('.painting.in').getAnimations()[0].pause()");
    await hover(tile("nile"));
    await settled("nile");
    await order("morning", "rain", "nile");
  });

  it("follows the last mouse or keyboard input during a running fade", async () => {
    await load();
    await openPicker();
    await trace();
    await hover(tile("rain"));
    await press("ArrowRight");
    await until("document.querySelector('.focus').dataset.scene === 'sunset'");
    // Hold this animation open so the next preview cannot rely on animationend.
    await evaluate("document.querySelector('.painting.in').getAnimations()[0].pause()");
    const [x, y] = await evaluate<[number, number]>(`(() => {
      const r = document.querySelector('[data-id=rain]').getBoundingClientRect();
      return [r.left + 4, r.top + 4];
    })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await settled("rain");
    await order("morning", "sunset", "rain");
  });

  beforeAll(async () => {
    execFileSync("node", [join(mac, "design/compare.mjs"), "--build", out]);
    await browser.start();
  }, 30_000);
  afterAll(() => browser.stop());
  afterEach(async () => { expect(await evaluate("window.harness?.broken ?? ''")).toBe(""); });

  it("opens from the Focus toolbar, Settings and the profile sheet with the same picker", async () => {
    await load();
    await openPicker();
    expect(await evaluate("document.querySelector('#picker h2')?.textContent")).toBe("Olive grove");
    expect(await evaluate("[...document.querySelectorAll('#picker .tileBtn')].map((item) => item.dataset.id)")).toEqual([
      "plain", "dawn", "morning", "sunset", "evening", "rain", "winter", "nile", "lavender", "cove", "desert",
    ]);
    expect(await evaluate("!!document.querySelector('#picker input[type=range], #picker .photo')")).toBe(false);
    await press("Escape");
    await load("screen=settings");
    await click(".tabs [role=tab]:nth-child(2)");
    await until("document.querySelector('.form')");
    await evaluate("document.querySelector('[aria-label=Background]')?.scrollIntoView({block:'center'})");
    await click("[aria-label='Background'], [aria-label='الخلفية']");
    await until("document.querySelector('#picker:not([hidden])')");
    await press("Escape");
    await load();
    await click(".tools .cut + .rd");
    await until("document.querySelector('.sheet')");
    await evaluate("document.querySelector('.sheet [aria-label=Background]')?.scrollIntoView({block:'center'})");
    await click(".sheet [aria-label='Background'], .sheet [aria-label='الخلفية']");
    await until("document.querySelector('#picker:not([hidden])')");
  });

  it("saves the pick, the synced background, and shows it during a running session", async () => {
    await load();
    await openPicker();
    await click("#picker [data-id=nile]");
    await until("document.querySelector('.focus')?.dataset.scene === 'nile'");
    expect((await data()).clock!.settings!.background).toBe("evening");
    expect(JSON.parse((await stored())!)).toEqual({ default: { scene: "nile", follow: false, synced: "evening" } });
    expect(await evaluate("document.querySelector('.scene-page').dataset.theme")).toBe("dark");
    await openPicker();
    await click("#picker [data-id=plain]");
    await until("document.querySelector('.focus')?.dataset.scene === 'plain'");
    expect((await data()).clock!.settings!.background).toBe("plain");
    expect(await evaluate("document.querySelector('.scene-page').dataset.theme")).toBeUndefined();
    expect((await data()).profile.background).toBe("plain");
  });

  it("keeps a change made while a picture is still opening", async () => {
    await load();
    await openPicker();
    await evaluate(`{ const decode = HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = function () { return new Promise((done) => { window.opened = done; }).then(() => decode.call(this)); }; }`);
    await click("#picker [data-id=rain]");
    await evaluate("document.querySelector('.tools .btn.p').click()");
    await until("window.harness.data().clock.since === null");
    await evaluate("window.opened()");
    await until("!document.querySelector('#picker')");
    expect((await data()).clock!.since).toBeNull();
    expect(JSON.parse((await stored())!).default.scene).toBe("rain");
  });

  it("never jumps when a third picture is wanted during a fade", async () => {
    await load();
    await openPicker();
    await hover("#picker [data-id=rain]");
    await until("document.querySelector('.painting.in')?.dataset.scene === 'rain'");
    await evaluate(`{ window.seen = []; const look = () => { const all = [...document.querySelectorAll(".painting")]; window.seen.push(all.map((item) => [item.dataset.scene, Number(getComputedStyle(item).opacity)])); window.looking = requestAnimationFrame(look); }; look(); }`);
    await hover("#picker [data-id=nile]");
    await until("document.querySelectorAll('.painting').length === 1 && document.querySelector('.painting').dataset.scene === 'nile'");
    const seen = await evaluate<[string, number][][]>("cancelAnimationFrame(window.looking), window.seen");
    // How much of each picture is visible, frame by frame.
    const parts = seen.map((layers) => Object.fromEntries(layers.map(([id, opacity], index) => [id, index || layers.length === 1 ? opacity : 1 - layers[1]![1]])));
    const jumps = parts.slice(1).map((part, index) => Math.abs((part.morning ?? 0) - (parts[index]!.morning ?? 0)));
    expect(Math.max(...jumps)).toBeLessThan(0.45);
    expect(parts.some((part) => "morning" in part && "nile" in part)).toBe(false);
  });

  it("opens only the picture it shows, not all of them", async () => {
    await load();
    await evaluate(`{ window.opened = []; const decode = HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = function () { window.opened.push(this.src.split("/").pop()); return decode.call(this); }; }`);
    await openPicker();
    await click("#picker [data-id=cove]");
    await until("document.querySelector('.focus')?.dataset.scene === 'cove'");
    expect(await evaluate("[...new Set(window.opened)]")).toEqual(["cove.webp"]);
  });

  it("draws the picker in the dark theme in Settings", async () => {
    await load("screen=settings&theme=dark");
    await click(".tabs [role=tab]:nth-child(2)");
    await until("document.querySelector('.form')");
    await evaluate("document.querySelector('[aria-label=Background]')?.scrollIntoView({block:'center'})");
    await click("[aria-label='Background']");
    await until("document.querySelector('#picker')");
    expect(await evaluate("getComputedStyle(document.querySelector('#picker')).backgroundColor")).toBe("rgb(27, 37, 34)");
  });

  it("cancels a preview with Escape and by leaving, and puts the old picture and the focus back", async () => {
    await load();
    await openPicker();
    await evaluate("document.querySelector('#picker [data-id=morning]')?.focus()");
    await press("ArrowRight");
    await until("document.querySelector('.focus')?.dataset.scene === 'sunset'");
    await press("Escape");
    await until("!document.querySelector('#picker:not([hidden])')");
    await until("document.querySelector('.focus')?.dataset.scene === 'morning'");
    expect(await evaluate("document.activeElement?.getAttribute('aria-label')")).toBe("Background");
    expect((await data()).profile.background).toBe("morning");
    await openPicker();
    await hover("#picker [data-id=rain]");
    await new Promise((done) => setTimeout(done, 250));
    await until("document.querySelector('.focus')?.dataset.scene === 'rain'");
    await click("#page-title");
    await until("!document.querySelector('#picker:not([hidden])')");
    await until("document.querySelector('.focus')?.dataset.scene === 'morning'");
  });

  it("never holds more than two pictures, and one after ten quick changes", async () => {
    await load();
    await openPicker();
    await evaluate("document.querySelector('#picker [data-id=plain]')?.focus()");
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowDown"])
    {
      await press(key);
      expect(await evaluate("document.querySelectorAll('.backdrop .painting').length")).toBeLessThanOrEqual(2);
    }
    const last = await evaluate<string>("document.activeElement?.dataset.id ?? ''");
    await until(`document.querySelector('.focus')?.dataset.scene === ${JSON.stringify(last)}`);
    await until("document.querySelectorAll('.backdrop .painting').length === 1");
    expect(await evaluate("document.querySelector('.painting').dataset.scene")).toBe(last);
    expect(await scene()).toBe(last);
  });

  it("changes at once with reduced motion, and keeps the old picture when a new one fails", async () => {
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    try {
      await load();
      await openPicker();
      await click("#picker [data-id=cove]");
      await until("document.querySelector('.focus')?.dataset.scene === 'cove'");
      expect(await evaluate("document.getAnimations().filter((move) => move.playState === 'running').length")).toBe(0);
    } finally {
      await send("Emulation.setEmulatedMedia", { features: [] });
    }
    await load();
    await evaluate(`HTMLImageElement.prototype.decode = function () { return Promise.reject(new Error("no")); }`);
    await openPicker();
    await click("#picker [data-id=desert]");
    await until("document.querySelector('#picker [role=status]:not([hidden])')");
    await until("document.querySelector('.focus')?.dataset.scene === 'morning'");
    expect((await data()).clock!.settings!.background).toBe("morning");
  });

  it("follows the time of day, including after waking, and turns follow off when a picture is picked", async () => {
    await load();
    await openPicker();
    await click("#picker [role=switch]");
    await until("document.querySelector('#picker [role=switch]')?.getAttribute('aria-checked') === 'true'");
    const hour = await evaluate<number>("new Date(Date.now()).getHours()");
    const want = hour < 5 ? "evening" : hour < 8 ? "dawn" : hour < 17 ? "morning" : hour < 20 ? "sunset" : "evening";
    await until(`document.querySelector('.focus')?.dataset.scene === ${JSON.stringify(want)}`);
    const before = (await data()).profile.background;
    await evaluate(`{
      const now = Date.now;
      Date.now = () => Date.parse("2026-12-31T21:30:00+02:00");
      document.dispatchEvent(new Event("visibilitychange"));
      window.__restoreNow = now;
    }`);
    await until("document.querySelector('.focus')?.dataset.scene === 'evening'");
    expect((await data()).profile.background).toBe(before);
    await evaluate("Date.now = window.__restoreNow");
    await click("#picker [data-id=winter]");
    await until("document.querySelector('.focus')?.dataset.scene === 'winter'");
    expect(JSON.parse((await stored())!).default.follow).toBe(false);
  });

  it("keeps the profile sheet choice until Save and drops it on Cancel", async () => {
    await load();
    const before = await data();
    await click(".tools .cut + .rd");
    await until("document.querySelector('.sheet')");
    await evaluate("document.querySelector('.sheet [aria-label=Background]')?.scrollIntoView({block:'center'})");
    await click(".sheet [aria-label='Background'], .sheet [aria-label='الخلفية']");
    await until("document.querySelector('#picker:not([hidden])')");
    await click("#picker [data-id=lavender]");
    await until("document.querySelector('.focus')?.dataset.scene === 'lavender'");
    await click(".sheet .ft .btn:not(.p)");
    await until("!document.querySelector('.sheet')");
    await until("document.querySelector('.focus')?.dataset.scene === 'morning'");
    expect(await data()).toEqual(before);
    expect(await stored()).toBeNull();
    await click(".tools .cut + .rd");
    await until("document.querySelector('.sheet')");
    await evaluate("document.querySelector('.sheet [aria-label=Background]')?.scrollIntoView({block:'center'})");
    await click(".sheet [aria-label='Background'], .sheet [aria-label='الخلفية']");
    await until("document.querySelector('#picker:not([hidden])')");
    await click("#picker [data-id=lavender]");
    await until("document.querySelector('.focus')?.dataset.scene === 'lavender'");
    await click("[data-sheet-submit]");
    await until("!document.querySelector('.sheet')");
    expect((await data()).clock!.settings!.background).toBe("morning");
    expect(JSON.parse((await stored())!)).toEqual({ session: { scene: "lavender", follow: false, synced: "morning" } });
    expect(await scene()).toBe("lavender");
  });
});
