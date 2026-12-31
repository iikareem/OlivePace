import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialDesktop, type DesktopOptions } from "@/lib/desktop";
import { validOptions } from "./shortcut";

const stored = new Map<string, string>();
let registered: string;
let taken: string;

const host = {
  configure: vi.fn(async (options: DesktopOptions) => {
    if (options.toggle && options.toggle === taken) throw new Error("Shortcut unavailable");
    registered = options.toggle;
    return options.startup;
  }),
};

// Each launch starts the page afresh and keeps only what was stored.
async function launch() {
  registered = "";
  vi.resetModules();
  const app = await import("./shortcut");
  await app.restoreShortcuts("en");
  return app;
}

beforeEach(() => {
  stored.clear();
  taken = "";
  vi.stubGlobal("window", { oliveDesktop: host });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

it("registers the default on the first launch and again on the next", async () => {
  const first = await launch();
  expect(registered).toBe("Control+Alt+Command+P");
  expect(first.options().toggle).toBe("Control+Alt+Command+P");
  await launch();
  expect(registered).toBe("Control+Alt+Command+P");
});

it("survives a language change", async () => {
  const { restore } = await launch();
  await restore("ar-EG");
  expect(registered).toBe("Control+Alt+Command+P");
});

it("stays off once cleared", async () => {
  const { configure, options } = await launch();
  await configure("en", { ...options(), toggle: "" });
  await launch();
  expect(registered).toBe("");
});

it("keeps a combination chosen before", async () => {
  stored.set("olivepace:desktop:v1", JSON.stringify({ tray: false, startup: false, toggle: "Control+Alt+P", focus: "", floating: "" }));
  await launch();
  expect(registered).toBe("Control+Alt+P");
});

it("continues with none when another app has the combination", async () => {
  taken = "Control+Alt+Command+P";
  const first = await launch();
  expect(registered).toBe("");
  expect(first.options().toggle).toBe("");
  expect(first.shortcutsUnavailable()).toBe(false);
  taken = "";
  await launch();
  expect(registered).toBe("");
});

it("takes two or more different modifiers and a key, with or without ⌘", () => {
  const valid = (toggle: string) => validOptions({ ...initialDesktop, toggle });
  for (const toggle of ["", "Control+Alt+Command+P", "Control+Shift+1", "Alt+Command+Z", "Control+Alt+Shift+P"])
    expect(valid(toggle)).toBe(true);
  for (const toggle of ["Command+P", "Control+P", "P", "Control+Control+P", "Control+Alt+Command", "Alt+F4", "Control+Alt+p"])
    expect(valid(toggle)).toBe(false);
  expect(validOptions({ ...initialDesktop, focus: "Alt+Command+P", toggle: "Alt+Command+P" })).toBe(false);
});
