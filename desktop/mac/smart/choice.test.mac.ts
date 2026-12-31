import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { dist, mac, overlay, root } from "../resolve";
import { driver, hasChrome } from "../design/browser";
import { filterGroups } from "./choice";

const out = join(dist, "preview-choice");

it("lists word starts first and keeps the given order otherwise", () => {
  const groups = [{ label: "One", options: [{ value: 1, label: "Airport" }, { value: 2, label: "Portfolio" }] }, { options: [{ value: 3, label: "Port wine" }] }];
  expect(filterGroups(groups, "port").flatMap((group) => group.options.map((option) => option.value))).toEqual([2, 3, 1]);
  expect(filterGroups(groups, "zz")).toEqual([]);
  expect(filterGroups([...groups, { label: "Empty", options: [] }], "")).toEqual(groups);
});

// These drive the real components in Chrome, because focus and placement need a browser.
describe.skipIf(!hasChrome)("dropdowns in a browser", () => {
  const browser = driver();
  const { send, evaluate, until, press, type, click } = browser;
  const trigger = (name: string) => `#${name} [aria-haspopup]`;
  const focus = (name: string) => evaluate(`document.querySelector('${trigger(name)}').focus()`);
  const value = (name: string) => evaluate<string>(`document.querySelector('#${name} output').textContent`);
  const rows = () => evaluate<string[]>("[...document.querySelectorAll('.pop [role=option] .l')].map((row) => row.textContent)");
  const opened = () => evaluate<boolean>("!!document.querySelector('.pop')");
  const focusedOn = (name: string) => evaluate<boolean>(`document.activeElement === document.querySelector('${trigger(name)}')`);
  // The highlighted row, as a screen reader finds it from the focused control.
  const active = () => evaluate<string | undefined>(
    "document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))?.querySelector('.l').textContent");
  const chosen = () => evaluate<string[]>("[...document.querySelectorAll('.pop [aria-selected=true] .l')].map((row) => row.textContent)");
  async function load(lang = "en") {
    const url = pathToFileURL(join(out, "index.html")).href;
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: `${url}#lang=${lang}` });
    await until("document.documentElement.dataset.ready && document.querySelector('#profile')");
  }

  beforeAll(async () => {
    await mkdir(out, { recursive: true });
    await build({
      absWorkingDir: mac,
      tsconfig: "tsconfig.json",
      entryPoints: ["design/choice-harness.tsx"],
      outfile: join(out, "choice.js"),
      bundle: true,
      jsx: "automatic",
      target: "es2022",
      plugins: [overlay],
      loader: { ".css": "empty" },
    });
    for (const file of [join(root, "src/app/palettes.css"), join(mac, "styles/base.css"), join(mac, "styles/smart.css")])
      await copyFile(file, join(out, file.split("/").at(-1)!));
    await writeFile(join(out, "index.html"), `<!doctype html><html lang="en" data-palette="classic" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="palettes.css"><link rel="stylesheet" href="base.css"><link rel="stylesheet" href="smart.css"></head>
<body><div id="root"></div><script src="choice.js"></script></body></html>`);
    await browser.start();
  }, 30_000);
  afterAll(() => browser.stop());
  beforeEach(() => load());

  it("moves through a short list with every key and returns focus", async () => {
    await focus("priority");
    await press("ArrowDown");
    expect(await active()).toBe("Medium");
    expect(await chosen()).toEqual(["Medium"]);
    expect(await evaluate("document.querySelector('.pop input')")).toBeNull();
    await press("ArrowDown");
    expect(await active()).toBe("Low");
    await press("ArrowDown", "Home");
    expect(await active()).toBe("High");
    await press("End", "ArrowUp");
    expect(await active()).toBe("Medium");
    await press("l");
    expect(await active()).toBe("Low");
    expect(await value("priority")).toBe("1");
    await press("Enter");
    expect(await value("priority")).toBe("0");
    expect(await opened()).toBe(false);
    expect(await focusedOn("priority")).toBe(true);
    await press(" ", "h", " ");
    expect(await value("priority")).toBe("2");
    expect(await opened()).toBe(false);
  });

  it("closes on Escape, an outside click and Tab without changing the value", async () => {
    await focus("priority");
    await press("ArrowDown", "Home", "Escape");
    expect(await opened()).toBe(false);
    expect(await focusedOn("priority")).toBe(true);
    await click(trigger("links"));
    expect(await opened()).toBe(true);
    await click("#date output");
    expect(await opened()).toBe(false);
    await until(`document.activeElement === document.querySelector('${trigger("links")}')`);
    await press("Enter");
    await click("input[aria-label=Elsewhere]");
    expect(await opened()).toBe(false);
    expect(await evaluate("document.activeElement.ariaLabel")).toBe("Elsewhere");
    await focus("length");
    await press("Enter", "Tab");
    expect(await opened()).toBe(false);
    expect(await value("priority")).toBe("1");
  });

  it("opens an empty search on the current choice and starts afresh each time", async () => {
    await click(trigger("category"));
    expect(await evaluate("document.activeElement.value")).toBe("");
    expect(await evaluate("document.activeElement.placeholder")).toBe("Find or create a category");
    expect(await rows()).toEqual(["Portfolio", "Design", "Learning", "Admin"]);
    expect(await active()).toBe("Design");
    await type("lea");
    expect(await rows()).toEqual(["Learning", "Create category “lea”"]);
    expect(await active()).toBe("Learning");
    expect(await evaluate("document.querySelector('.pop u').textContent")).toBe("Lea");
    expect(await evaluate("document.querySelector('.pop [role=status]').textContent")).toBe("1 found, Create category “lea”");
    await press("Escape", "Enter");
    expect(await rows()).toHaveLength(4);
    await click(".pop [role=group]:last-child [role=option]:last-child");
    expect(await value("category")).toBe("44444444-4444-4444-8444-444444444444 ");
  });

  it("offers Create last, after a divider, and only for a new name", async () => {
    await click(trigger("category"));
    await type("de");
    expect(await active()).toBe("Design");
    expect(await evaluate("document.querySelector('.op.new').previousElementSibling.tagName")).toBe("HR");
    expect(await evaluate("!!document.querySelector('.op.new svg')")).toBe(true);
    await press("End", "Enter");
    expect(await value("category")).toBe("22222222-2222-4222-8222-222222222222 de");
    await press("Enter");
    await type("design");
    expect(await rows()).toEqual(["Design"]);
  });

  it("does not offer Create or search where there is nothing to create", async () => {
    await click(trigger("task"));
    expect(await rows()).toEqual([
      "Write the project introduction", "Choose images for the case study", "Review this week’s notes", "Draft the cover layout", "Focus without a task",
    ]);
    expect(await active()).toBe("Focus without a task");
    expect(await evaluate("document.querySelector('.pop input')")).toBeNull();
    await press("Escape");
    await click(trigger("profile"));
    expect(await active()).toBe("Default");
  });

  it("keeps several choices open while ticking", async () => {
    await focus("links");
    await press("Enter");
    expect(await rows()).toEqual([
      "Publish my portfolio", "Read six books this winter", "Learn touch typing", "Work on my portfolio", "Read 10 pages", "Take a walk", "Practice typing",
    ]);
    await press("Enter", "ArrowDown", "Enter");
    expect(await opened()).toBe(true);
    expect(await value("links")).toBe("portfolio books");
    expect(await chosen()).toEqual(["Publish my portfolio", "Read six books this winter"]);
    await press("Enter");
    expect(await value("links")).toBe("portfolio");
    await type("typ");
    expect(await rows()).toEqual(["Learn touch typing", "Practice typing"]);
    expect(await evaluate("document.querySelector('.pop .hi u').textContent")).toBe("typ");
    await press("Escape");
    expect(await focusedOn("links")).toBe(true);
  });

  it("accepts typed dates, alone or with a time", async () => {
    await click(trigger("date"));
    expect(await active()).toBe("Tomorrow");
    await type("5 jan");
    expect(await rows()).toEqual(["Tue 5 Jan"]);
    await press("Enter");
    expect(await value("date")).toBe("2027-01-05");
    await press("Enter");
    await type("next fri 3pm");
    expect(await rows()).toEqual(["Fri 8 Jan, 15:00"]);
    await press("Enter");
    expect(await value("date")).toBe("2027-01-08 15:00");
    await press("Enter");
    await type("nonsense");
    expect(await rows()).toEqual([]);
    expect(await evaluate("document.querySelector('.pop .ls').textContent")).toBe("Not a date yet. Try “tomorrow” or “5 jan”.");
    await press("Enter");
    expect(await opened()).toBe(true);
  });

  it("shows the whole month with busy days, and moves through it by key", async () => {
    await click(trigger("date"));
    const month = () => evaluate<string>("document.querySelector('.pop b').textContent");
    const days = () => evaluate<string[]>("[...document.querySelectorAll('.pop [data-day]:not(.o2)')].map((day) => day.dataset.day)");
    expect(await month()).toBe("January 2027");
    expect(await days()).toHaveLength(31);
    expect(await evaluate("[...document.querySelectorAll('.pop .has')].map((day) => day.dataset.day)")).toEqual(["2026-12-31", "2027-01-02"]);
    await evaluate("document.querySelector('.pop [data-day][tabindex=\"0\"]').focus()");
    await press("ArrowRight", "ArrowDown");
    await until("document.activeElement.dataset.day === '2027-01-09'");
    await click(".pop [aria-label='Next month']");
    expect(await month()).toBe("February 2027");
    expect(await days()).toHaveLength(28);
    await click(".pop [data-day='2027-02-14']");
    expect(await value("date")).toBe("2027-02-14");
    expect(await opened()).toBe(false);
    expect(await focusedOn("date")).toBe(true);
  });

  it("accepts typed lengths and suggests the last one", async () => {
    await click(trigger("length"));
    expect(await rows()).toEqual(["1h", "15 min", "25 min", "45 min", "1h 30m"]);
    expect(await active()).toBe("25 min");
    await type("1h 30");
    expect(await rows()).toEqual(["1h 30m"]);
    await press("Enter");
    expect(await value("length")).toBe("90");
    await press("Enter");
    await type("50");
    await press("Enter");
    expect(await value("length")).toBe("50");
    await press("Enter");
    expect(await active()).toBe("50 min");
    await type("9999");
    expect(await rows()).toEqual([]);
  });

  it("stays inside the window: below, above, scrolled, and the calendar whole", async () => {
    const boxes = (name: string) => evaluate<{ top: number; bottom: number; left: number; right: number; from: number; to: number; scrolls: boolean }>(`(() => {
      const menu = document.querySelector('.pop').getBoundingClientRect();
      const box = document.querySelector('${trigger(name)}').getBoundingClientRect();
      const list = document.querySelector('.pop .ls');
      return { top: menu.top, bottom: menu.bottom, left: menu.left, right: menu.right, from: box.top, to: box.bottom, scrolls: list.scrollHeight > list.clientHeight };
    })()`);
    await click(trigger("links"));
    const down = await boxes("links");
    expect(down.top).toBeCloseTo(down.to + 6, 0);
    await press("Escape");
    await click(trigger("bottom"));
    const up = await boxes("bottom");
    expect(up.bottom).toBeCloseTo(up.from - 6, 0);
    expect(up.bottom - up.top).toBeLessThanOrEqual(320);
    expect(up.left).toBeGreaterThanOrEqual(8);
    await press("Escape");
    await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 420, deviceScaleFactor: 1, mobile: false });
    try {
      await click(trigger("links"));
      const small = await boxes("links");
      expect(small.bottom).toBeLessThanOrEqual(412);
      expect(small.top).toBeGreaterThanOrEqual(8);
      expect(small.scrolls).toBe(true);
      await press("End");
      expect(await evaluate(`(() => {
        const row = document.querySelector('.pop .hi').getBoundingClientRect();
        const list = document.querySelector('.pop .ls').getBoundingClientRect();
        return row.bottom <= list.bottom + 1 && row.top >= list.top - 1;
      })()`)).toBe(true);
      await press("Escape");
      await click(trigger("date"));
      const whole = await boxes("date");
      expect(whole.bottom - whole.top).toBeGreaterThan(320);
      expect(whole.top).toBeGreaterThanOrEqual(8);
      expect(whole.bottom).toBeLessThanOrEqual(412);
    } finally {
      await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 760, deviceScaleFactor: 1, mobile: false });
    }
  });

  it("names sounds, and previews one without choosing it", async () => {
    await click(trigger("sound"));
    expect(await rows()).toEqual(["Zen Bell", "Soft Chime", "Crystal", "Wooden Block", "Classic Alarm", "Digital Beep", "Silent"]);
    await click(".pop [aria-label='Preview sound · Crystal']");
    expect(await opened()).toBe(true);
    expect(await value("sound")).toBe("wood");
  });

  it("speaks Arabic, right to left", async () => {
    await load("ar");
    await click(trigger("date"));
    expect(await rows()).toEqual(["النهارده", "بكره", "الأسبوع الجاي", "من غير تاريخ"]);
    expect(await evaluate("[document.querySelector('.pop').getBoundingClientRect().right, document.querySelector('#date [aria-haspopup]').getBoundingClientRect().right]"))
      .toSatisfy(([menu, button]: [number, number]) => Math.abs(menu - button) < 1);
    await type("بكره الساعة ٣ العصر");
    expect(await rows()).toEqual(["بكره، ١٥:٠٠"]);
    await press("Enter");
    expect(await value("date")).toBe("2027-01-01 15:00");
    await press("Enter");
    await type("يوم الأحد");
    await press("Enter");
    expect(await value("date")).toBe("2027-01-03");
    await click(trigger("length"));
    await type("ساعة ونص");
    expect(await rows()).toEqual(["١ س ٣٠ د"]);
    await press("Enter");
    expect(await value("length")).toBe("90");
    await click(trigger("priority"));
    expect(await rows()).toEqual(["عالية", "متوسطة", "قليلة"]);
  });
});
