/* global Buffer, URLSearchParams, process, console, setTimeout, clearTimeout */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, copyFile, access, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import sharp from "sharp";
import { checkCopies, desktop, dist, locate, mac, overlay, root } from "../resolve.ts";
import { packScenes } from "../scenes/pack.mjs";
import { serve } from "./serve.ts";

const here = join(mac, "design");
// The approved design images are not in the repository. Their folder is given by name, and without it the screens are only rendered.
const design = process.env.MAC_DESIGN ?? "";
const artifacts = join(dist, "design");
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const WIDTH = 1180;
const HEIGHT = 760;
const SCALE = 2;

const screens = design ? readdir(design).then((files) =>
  files.filter((name) => name.endsWith(".png")).map((name) => name.slice(0, -4)).sort(),
) : Promise.resolve([]);

const many = "- Send the draft to Mona tomorrow 10am 15m\n- Resize the cover images #Design 30m\n- Book the photographer 5 jan\n- Read chapter four #Learning fri 45m";
// Under the real Account with a stand-in for the sync, see fake-sync.ts.
const synced = ["loading", "syncing", "offline", "migration", "error", "expired", "storage", "invalid", "rejected", "blank", "pastClash", "manyClash"];
const fakes = { [join(desktop, "client.ts")]: "fake-client.ts", [join(root, "src/features/sync/controller.ts")]: "fake-sync.ts", [join(root, "src/features/sync/cache.ts")]: "fake-sync.ts" };
const fake = {
  name: "fake-server",
  setup({ onResolve }) {
    onResolve({ filter: /supabase\/(browser|config)$|\/(controller|cache)$/ }, ({ path, importer }) => {
      const found = fakes[locate(path, importer)];
      return found && !importer.startsWith(here) ? { path: join(here, found) } : undefined;
    });
  },
};
const adding = {
  add: { height: 156, text: "Choose cover images tomorrow 3pm 45m !high" },
  "add-dark": { height: 156, text: "Choose cover images tomorrow 3pm 45m !high", open: "date" },
  "add-create": { height: 156, text: "Collect three quotes fri 30m #Research" },
  "add-block": { height: 187, page: "plan", kind: "block", text: "Case study 2-3:30pm" },
  "add-habit": { height: 156, page: "habits", text: "Stretch mon, wed and fri" },
  "add-many": { height: 265, paste: many },
  "add-arabic": { height: 156, text: "اكتب مقدمة العرض بكره الساعة ٣ العصر ٤٥ دقيقة" },
  // Without a design image: looked at by eye.
  "add-empty": { text: "" },
  "add-idea": { kind: "idea", text: "Ask Mona about the cover tomorrow 30m #Design" },
  "add-goal": { page: "goals", kind: "goal", text: "Launch the shop 20 jan", steps: "- Photos\n- Prices\n- Test orders" },
  "add-session": { page: "insights", kind: "session", text: "Read the brief 25m" },
  "add-duplicate": { text: "choose images for the case study" },
  "add-monthly": { text: "Pay the rent every month" },
  "add-free": { page: "plan", kind: "block", text: "Team call" },
  "add-kinds": { text: "", open: "kind" },
  "add-long": { text: `${"Write the introduction for the project page and check every link, name and picture ".repeat(3)}#Research_and_writing_for_the_new_portfolio_website_project_2027 tomorrow 45m !high every day` },
  "add-lines": { paste: Array.from({ length: 63 }, (_, index) => `${index + 1}. Check page ${index + 1} of the long project report before sending it to the team tomorrow 15m #Design`).join("\n") },
};

// Buttons pressed one after another on the Focus page, looked at by eye.
const tab = (index) => `[role=tab]:nth-child(${index})`;
const filter = ".bar .choice .pick";
const choose = (index) => `.pop :nth-child(${index} of [role=option])`;
const images = "[data-row=images] .t";
const settingsTab = (index) => `.tabs [role=tab]:nth-child(${index})`;
const more = ".bar .seg .choice .pick";
const opening = {
  "focus-ideas": [tab(2)],
  "focus-sessions": [tab(3)],
  "focus-log": [tab(3), ".li.log"],
  "focus-session": [tab(3), ".li.log ~ .li"],
  "focus-parts": [tab(3), ".li.log ~ .li", ".part .acts button"],
  "focus-profile": [".tools .cut + .rd"],
  "focus-panel": [],
  "editor-menu": [images, ".sheet .fr .pick"],
  editor: [images],
  "sheet-date": [images, ".sheet .fr:nth-child(2) .pick"],
  "sheet-time": [images, ".sheet .fr:nth-child(2) .choice:last-child .pick"],
  "sheet-parent": [images, ".sheet .fr:nth-child(7) .pick"],
  "sheet-links": [images, ".sheet .partof .pick"],
  "sheet-archive": [images, ".sheet .ft .btn"],
  "sheet-block": ["[data-block=block-images] .open"],
  "habits-archived": [".key button"],
  "goals-sheet": [".goal h2 button"],
  "plan-filter": [filter],
  "plan-archived": [filter, choose(4)],
  "plan-removed": [filter, choose(5)],
  "plan-none": [filter, choose(3), filter, choose(8)],
  "plan-calendar": [".bar > .ib[aria-expanded]"],
  "plan-due": [".cal > .due"],
  "plan-day": [".wk button:nth-child(6)"],
  "plan-adding": [".gb"],
  "insights-today": [more, choose(1)],
  "insights-month": [".bar .seg button:nth-child(2)"],
  "insights-year": [more, choose(5)],
  "insights-custom": [more, ".pop [role=group]:last-child [role=option]"],
  "insights-drill": [".report [data-part]"],
  "insights-leaf": [".report [data-part]", ".report [data-part]"],
  "insights-day": [".cols button:enabled"],
  "insights-data": [".report .hov .ib"],
  "today-sync": [".foot button.state"],
  "settings-leave": [settingsTab(6), ".form section:first-child .btn"],
  "settings-delete": [settingsTab(6), ".form section:last-child .btn"],
  "settings-focus": [settingsTab(2)],
  "settings-appearance": [settingsTab(3)],
  "settings-sounds": [settingsTab(4)],
  "settings-shortcuts": [settingsTab(5)],
  "settings-account": [settingsTab(6)],
  "settings-recording": [settingsTab(5), ".keys"],
};

// Each panel and floating timer in the menu bar images, without the desktop around it.
const crops = {
  running: [46, 92, 312, 246],
  ready: [434, 92, 312, 282],
  "time’s up": [822, 92, 312, 242],
  minimal: [46, 512, 190, 60],
  compact: [262, 512, 284, 92],
  expanded: [572, 512, 330, 192],
};

// "today-long-dark-arabic-small" is a page, any states, then how to show it.
function parseName(name) {
  const parts = name.split("-");
  const take = (word) => parts.includes(word) && !!parts.splice(parts.indexOf(word), 1);
  const dark = take("dark");
  const arabic = take("arabic");
  const small = take("small");
  const twelve = take("twelve");
  const base = parts.filter((part) => part !== "asimage").join("-");
  const add = arabic && adding[`${base}-arabic`] || dark && adding[`${base}-dark`] || adding[base];
  const open = Object.keys(opening).find((key) => base === key || base.startsWith(`${key}-`));
  const states = open ? base.slice(open.length + 1).split("-") : parts.slice(1);
  const query = new URLSearchParams({
    screen: add ? add.page ?? "today" : open && ["editor", "sheet"].includes(parts[0]) ? "plan" : parts[0], state: add ? parts.includes("asimage") ? "asimage" : "" : states.join(","),
    theme: dark ? "dark" : "light", lang: arabic ? "ar" : "en",
  });
  if (parts[0] === "panelstyle") {
    query.set("style", parts[1]);
    query.set("state", parts.slice(2).join(","));
  }
  if (["focus", "focus-dark"].includes(name)) query.set("state", "focusSample");
  if (["today", "today-dark", "today-arabic", "add", "add-dark", "add-create", "add-many", "add-arabic"].includes(name)) {
    query.set("state", "todaySample");
  }
  if (["plan", "plan-dark", "add-block"].includes(name)) query.set("state", "planSample");
  if (["habits", "habits-dark", "add-habit"].includes(name)) query.set("state", "habitsSample");
  if (["goals", "goals-dark"].includes(name)) query.set("state", "goalsSample");
  if (["garden", "garden-dark"].includes(name)) query.set("state", "gardenSample");
  if (parts[0] === "settings" && !states.some(Boolean)) query.set("state", "settingsSample");
  if (["insights", "insights-dark"].includes(name)) query.set("state", "insightsSample");
  if (["editor", "editor-menu"].includes(name)) query.set("state", name === "editor" ? "editorSample" : "editorMenuSample");
  if (parts[0] === "conflict") { query.set("screen", "today"); query.set("state", states.some(Boolean) ? states.join(",") : "pastClash"); }
  if (["leave", "delete"].includes(parts[1]) || query.get("state").split(",").some((state) => synced.includes(state))) query.set("account", "");
  if (twelve) query.set("twelve", "");
  if (open) query.set("press", [...small && parts[0] === "focus" ? [".scene-page > .bar .ib:last-child"] : [], ...opening[open]].join("|"));
  if (add) {
    query.set("add", "");
    for (const key of ["kind", "text", "paste", "steps", "open"]) if (add[key]) query.set(key, add[key]);
  }
  return { query, width: small ? 960 : WIDTH, height: small ? 620 : HEIGHT };
}

function step(data, width, x, y, channels = 4) {
  const i = (y * width + x) * channels;
  let edge = false;
  if (x + 1 < width) {
    const right = i + channels;
    if (Math.max(Math.abs(data[i] - data[right]), Math.abs(data[i + 1] - data[right + 1]), Math.abs(data[i + 2] - data[right + 2])) > 10) edge = true;
  }
  if (!edge && y + 1 < data.length / channels / width) {
    const below = i + width * channels;
    if (Math.max(Math.abs(data[i] - data[below]), Math.abs(data[i + 1] - data[below + 1]), Math.abs(data[i + 2] - data[below + 2])) > 10) edge = true;
  }
  return edge;
}

function score(left, right, width, height, x0 = 0, crop = width) {
  let changed = 0;
  let content = 0;
  const pixels = crop * height;
  const diff = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < crop; x++) {
      const px = x0 + x;
      const o = (y * width + px) * 4;
      const delta = Math.max(
        Math.abs(left[o] - right[o]),
        Math.abs(left[o + 1] - right[o + 1]),
        Math.abs(left[o + 2] - right[o + 2]),
      );
      const differ = delta > 24;
      if (differ) changed++;
      if (differ || step(left, width, px, y) || step(right, width, px, y)) content++;
      if (x0 === 0 && crop === width) {
        diff[o] = differ ? 255 : 0;
        diff[o + 1] = 0;
        diff[o + 2] = 0;
        diff[o + 3] = 255;
      }
    }
  }
  return {
    share: (changed / pixels) * 100,
    content: content ? (changed / content) * 100 : 0,
    diff,
    width,
    height,
  };
}

async function measure(aPath, bPath) {
  const [a, b] = await Promise.all([
    sharp(aPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    sharp(bPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
  ]);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) {
    throw new Error(`size mismatch ${a.info.width}x${a.info.height} vs ${b.info.width}x${b.info.height}`);
  }
  return score(a.data, b.data, a.info.width, a.info.height);
}

async function cropped(path, { x, y, w, h }) {
  return sharp(path).extract({ left: x * SCALE, top: y * SCALE, width: w * SCALE, height: h * SCALE }).png().toBuffer();
}

async function railShare(aPath, bPath, arabic) {
  const left = await sharp(aPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const right = await sharp(bPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = 212 * SCALE;
  const x0 = arabic ? left.info.width - width : 0;
  return score(left.data, right.data, left.info.width, left.info.height, x0, width);
}

async function pair(leftPath, rightPath, dest) {
  const left = await sharp(leftPath).png().toBuffer();
  const right = await sharp(rightPath).png().toBuffer();
  const meta = await sharp(left).metadata();
  await sharp({
    create: { width: meta.width * 2, height: meta.height, channels: 3, background: "#000" },
  })
    .composite([{ input: left, left: 0, top: 0 }, { input: right, left: meta.width, top: 0 }])
    .png()
    .toFile(dest);
}

function runChrome(url, dest, width, height) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(chrome, [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      `--window-size=${width},${height}`,
      `--force-device-scale-factor=${SCALE}`,
      `--screenshot=${dest}`,
      "--virtual-time-budget=4000",
      url,
    ], { env: { ...process.env, TZ: "Africa/Cairo" } });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Chrome exceeded 20 seconds"));
    }, 20_000);
    let err = "";
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolvePromise();
      else reject(new Error(err || `Chrome exited ${code}`));
    });
  });
}

async function pool(items, limit, work) {
  const pending = new Set();
  const results = [];
  for (const item of items) {
    const task = work(item).finally(() => pending.delete(task));
    pending.add(task);
    results.push(task);
    if (pending.size >= limit) await Promise.race(pending);
  }
  return Promise.all(results);
}

async function prove() {
  const today = join(design, "today.png");
  const dark = join(design, "today-dark.png");
  await mkdir(artifacts, { recursive: true });
  const same = await measure(today, today);
  const other = join(artifacts, "prove-dark.png");
  await copyFile(dark, other);
  const crossed = await measure(today, dark);
  const blank = join(artifacts, "prove-blank.png");
  const raw = await sharp(today).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const fill = Buffer.from(raw.data);
  const rail = 212 * 2;
  for (let y = 0; y < raw.info.height; y++) {
    for (let x = rail; x < raw.info.width; x++) {
      const o = (y * raw.info.width + x) * 4;
      fill[o] = raw.data[0];
      fill[o + 1] = raw.data[1];
      fill[o + 2] = raw.data[2];
      fill[o + 3] = 255;
    }
  }
  await sharp(fill, { raw: { width: raw.info.width, height: raw.info.height, channels: 4 } }).png().toFile(blank);
  const emptied = await measure(today, blank);
  console.log(`self ${same.share.toFixed(1)}% content ${same.content.toFixed(1)}%`);
  console.log(`dark ${crossed.share.toFixed(1)}% content ${crossed.content.toFixed(1)}%`);
  console.log(`blank ${emptied.share.toFixed(1)}% content ${emptied.content.toFixed(1)}%`);
  if (same.share !== 0 || same.content !== 0) throw new Error("self comparison was not 0.0%");
  if (crossed.share <= 50) throw new Error("dark comparison was not over 50%");
  if (emptied.content <= 50) throw new Error("blank content comparison was not over 50%");
}

async function prepare(out = join(dist, "preview")) {
  await mkdir(out, { recursive: true });
  await mkdir(artifacts, { recursive: true });
  const compiled = await build({
    absWorkingDir: mac,
    tsconfig: "tsconfig.json",
    entryPoints: [join(here, "preview.tsx"), join(here, "companion-preview.tsx")],
    outdir: out,
    bundle: true,
    format: "iife",
    jsx: "automatic",
    target: "es2022",
    plugins: [fake, overlay],
    loader: { ".css": "empty" },
    define: { "process.env.NEXT_PUBLIC_OLIVEPACE_VERSION": JSON.stringify(version), OLIVEPACE_SERVER: '{"url":"","key":""}' },
    metafile: true,
  });
  checkCopies(compiled.metafile.inputs, mac);
  await packScenes(out);
  await copyFile(join(mac, "styles/panels.css"), join(out, "panels.css"));
  await copyFile(join(root, "src/app/palettes.css"), join(out, "palettes.css"));
  await copyFile(join(mac, "styles/base.css"), join(out, "base.css"));
  await copyFile(join(mac, "styles/smart.css"), join(out, "smart.css"));
  await copyFile(join(mac, "styles/app.css"), join(out, "app.css"));
  await copyFile(join(mac, "styles/scenes.css"), join(out, "scenes.css"));
  await copyFile(join(here, "harness.css"), join(out, "harness.css"));
  for (const art of ["grove-morning.webp", "grove-evening.webp", "olivepace.svg", "google.png"]) await copyFile(join(root, "public", art), join(out, art));
  const html = `<!doctype html>
<html lang="en" data-palette="classic" data-theme="light">
<head>
<meta charset="utf-8">
<title>OlivePace</title>
<link rel="stylesheet" href="palettes.css">
<link rel="stylesheet" href="base.css">
<link rel="stylesheet" href="smart.css">
<link rel="stylesheet" href="app.css">
<link rel="stylesheet" href="scenes.css">
<link rel="stylesheet" href="harness.css">
</head>
<body>
<div id="root"></div>
<script src="preview.js"></script>
</body>
</html>`;
  await writeFile(join(out, "index.html"), html);
  for (const view of ["panel", "floating"]) await writeFile(join(out, `${view}.html`),
    html.replace("<body>", `<body class="pane" data-view="${view}">`).replace("preview.js", "companion-preview.js").replace(/.*harness.css.*\n/, ""));
  return out;
}

async function render(out, name) {
  const { query, width, height } = parseName(name);
  const shot = join(artifacts, `${name}.png`);
  const url = `http://127.0.0.1:${out.port}/index.html#${query.toString().replaceAll("+", "%20")}`;
  // Chrome sometimes fails to start at all, so one more try. Its picture is judged the same.
  await runChrome(url, shot, width, height).catch(() => runChrome(url, shot, width, height));
  await access(shot);
  const meta = await sharp(shot).metadata();
  if (meta.width !== width * SCALE || meta.height !== height * SCALE) throw new Error(`${name} rendered at ${meta.width}x${meta.height}`);
  const { channels } = await sharp(shot).stats();
  if (channels.every((channel) => channel.stdev < 1)) throw new Error(`${name} rendered nothing`);
  // Screens without a design image only have to render. They are looked at by eye.
  const image = name.replace("-asimage", "");
  if (!(await screens).includes(image)) return console.log(`${name} rendered`);
  const reference = join(design, `${image}.png`);
  const result = await measure(reference, shot);
  await pair(reference, shot, join(artifacts, `${name}-pair.png`));
  await sharp(result.diff, { raw: { width: result.width, height: result.height, channels: 4 } })
    .png()
    .toFile(join(artifacts, `${name}-diff.png`));
  const parts = [];
  if (image.startsWith("menubar")) for (const [part, [x, y, w, h]] of Object.entries(crops)) {
    const crop = await measure(await cropped(reference, { x, y, w, h }), await cropped(shot, { x, y, w, h }));
    parts.push({ part, share: crop.share, content: crop.content });
  }
  // The menu bar itself is drawn by the Mac, so those images are judged by their parts.
  const passed = parts.length ? parts.every(({ share }) => share <= 4) : result.share <= 3 && result.content <= 8;
  let line = `${image !== name ? "INFO" : passed ? "PASS" : "FAIL"}  ${name} overall ${result.share.toFixed(1)}% content ${result.content.toFixed(1)}%`;
  if (!passed && image === name) process.exitCode = 1;
  if (["today", "plan", "today-dark", "today-arabic"].includes(name)) {
    const rail = await railShare(reference, shot, name.endsWith("-arabic"));
    line += ` rail overall ${rail.share.toFixed(1)}% content ${rail.content.toFixed(1)}%`;
    if (rail.share > 1 || rail.content > 3) process.exitCode = 1;
  }
  // The add panel alone, whatever the page behind it.
  if (adding[image]) {
    const area = { x: 290, y: 112, w: 600, h: adding[image].height };
    const panel = await measure(await cropped(reference, area), await cropped(shot, area));
    line += ` panel overall ${panel.share.toFixed(1)}% content ${panel.content.toFixed(1)}%`;
  }
  for (const { part, share, content } of parts) line += `\n      ${share <= 4 ? "PASS" : "FAIL"}  ${part} overall ${share.toFixed(1)}% content ${content.toFixed(1)}%`;
  console.log(line);
}

const args = process.argv.slice(2);
if (!design && (!args.length || ["--panels", "--prove"].includes(args[0]))) {
  console.error("Set MAC_DESIGN to the folder with the design images, or name the screens to render, such as: npm run design today focus-dark");
  process.exitCode = 1;
} else if (args[0] === "--panels") {
  const { panelGate } = await import("./panel-gate.mjs");
  const rows = await panelGate({ out: await prepare(join(dist, "preview-panels")), references: join(design, "../panel-styles"), images: join(artifacts, "panels"), score });
  for (const row of rows) console.log(row.style, row.theme, row.state, row.height, row.refHeight, row.share?.toFixed(2) ?? row.reference);
  if (rows.some(row => row.style !== "calm" && row.share > 4)) process.exitCode = 1;
} else if (args[0] === "--prove") {
  await prove();
} else if (args[0] === "--build") {
  await prepare(resolve(args[1]));
} else if (args[0] === "--audit") {
  // Accessible names and text contrast on every page and sheet, in every palette.
  const { audit } = await import("./audit.mjs");
  const { server, port } = await serve(await prepare(join(dist, "preview-audit")));
  await audit({ port, parseName, names: args.slice(1) }).finally(() => server.close());
} else {
  const all = await screens;
  const requested = args.length ? args : all;
  await access(chrome);
  const dir = await prepare();
  const hosted = await serve(dir);
  try {
    await pool(requested, 4, (name) => render({ port: hosted.port }, name));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    hosted.server.close();
  }
  if (process.exitCode) process.exit(process.exitCode);
}
