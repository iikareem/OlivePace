/* global URLSearchParams */
import { Buffer } from "node:buffer";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { driver } from "./browser.ts";
import { serve } from "./serve.ts";

const styles = ["calm", "scenery", "dial", "day", "mini"];
const states = ["running", "ready", "time-up"];
const extras = ["paused", "break", "stopwatch", "plain", "arabic", "long", "empty"];
export async function panelGate({ out, references, images, score }) {
  const actual = await serve(out);
  const reference = await serve(references);
  const browser = driver();
  const { send, until, evaluate } = browser;
  const rows = [];
  await mkdir(images, { recursive: true });
  async function visit(url, selector) {
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url });
    await until(`document.querySelector(${JSON.stringify(selector)})`);
  }
  async function shot(selector, path) {
    const box = await evaluate(`(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      // Capture each panel on an integral CSS-pixel origin; wrapping desktop grids can otherwise
      // rasterize identical glyphs a pixel apart. Neither panel's internal layout is changed.
      node.scrollIntoView({ block: "center" });
      const before = node.getBoundingClientRect();
      node.style.position = "relative";
      node.style.left = (Math.round(before.left) - before.left) + "px";
      node.style.top = (Math.round(before.top) - before.top) + "px";
      const r = node.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: 312, height: Math.ceil(r.height), scale: 1 };
    })()`);
    const png = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: box });
    await writeFile(path, Buffer.from(png.data, "base64"));
    return box.height;
  }
  try {
    await browser.start();
    await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 760, deviceScaleFactor: 2, mobile: false });
    for (const theme of ["light", "dark"]) for (const style of styles) {
      for (const state of [...states, ...extras]) {
        const path = join(images, `${style}-${theme}-${state}`);
        const data = { ready: "idle", "time-up": "finished", running: "", arabic: "" }[state] ?? state;
        const query = new URLSearchParams({ screen: "panelstyle", style, theme, lang: state === "arabic" ? "ar" : "en",
          state: [data, theme === "dark" && state !== "plain" ? "evening" : "", "todaySample"].filter(Boolean).join(",") });
        await visit(`http://127.0.0.1:${actual.port}/index.html#${query}`, ".pn");
        const height = await shot(".pn", path + ".png");
        if (!states.includes(state)) continue;
        if (style === "calm" && state !== "running") {
          rows.push({ style, theme, state, height, reference: "menubar.png" });
          continue;
        }
        const running = state === "running";
        const index = running ? styles.indexOf(style) : ["day", "scenery", "dial", "mini"].indexOf(style) * 2 + (state === "time-up" ? 1 : 0);
        await visit(`http://127.0.0.1:${reference.port}/${running ? "running" : "states"}.html`, ".pn");
        await evaluate(`{ document.querySelector("#${theme === "dark" ? "dk" : "lt"}").checked = true; document.querySelectorAll(".pn")[${index}].id = "target"; }`);
        const refHeight = await shot("#target", path + "-ref.png");
        const max = Math.max(height, refHeight) * 2;
        const raw = (file, h) => sharp(file).ensureAlpha().extend({ top: 0, left: 0, right: 0, bottom: max - h * 2, background: theme === "dark" ? "#101816" : "#f5f8f7" }).raw().toBuffer();
        const [a,b] = await Promise.all([raw(path + ".png", height), raw(path + "-ref.png", refHeight)]);
        const diff = score(a, b, 624, max);
        rows.push({ style, theme, state, height, refHeight, share: diff.share });
      }
    }
  } finally {
    await browser.stop();
    actual.server.close();
    reference.server.close();
  }
  await writeFile(join(images, "scores.json"), JSON.stringify(rows, null, 2));
  return rows;
}
