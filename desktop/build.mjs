import { readFile, mkdir, writeFile, copyFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { fileURLToPath, URL } from "node:url";
import { resolve, join } from "node:path";
import process from "node:process";
import { parseEnv } from "node:util";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import sharp from "sharp";

const desktop = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(desktop, "..");
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const electron = process.argv[2] === "electron";
const dest = join(desktop, electron ? "electron/dist" : "dist");
const ui = electron ? join(dest, "ui") : dest;
const icons = join(root, "src-tauri/icons");
await Promise.all([ui, icons].map((path) => mkdir(path, { recursive: true })));

// Only forward the same two public values used by the Next client. A build
// without them asks for a project on first run. Never inline process.env.
const local = await readFile(join(root, ".env.local"), "utf8").then(parseEnv, (error) => {
  if (error.code !== "ENOENT") throw error;
  return {};
});
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? local.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ?? local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
if ((url || publishable) && (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)
    || !/^sb_publishable_[A-Za-z0-9_-]{16,200}$/.test(publishable))) {
  throw new Error("Use a hosted project URL and public publishable key, or omit both.");
}

const frontend = {
  absWorkingDir: desktop,
  tsconfig: "tsconfig.json",
  entryPoints: ["dashboard.tsx", "floating.tsx", ...(electron ? [] : ["tauri.ts"])],
  outdir: ui,
  bundle: true,
  minify: true,
  target: "es2022",
  loader: { ".css": "empty" },
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.NEXT_PUBLIC_OLIVEPACE_VERSION": JSON.stringify(version),
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(url),
    "process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(publishable),
  },
};
const compiled = await build({ ...frontend, write: false, metafile: true });
for (const file of compiled.outputFiles) {
  if (/olivepace:preview:v1|Write the project introduction|sb_secret_[a-zA-Z0-9_-]+/.test(file.text))
    throw new Error("Private or preview fixture in packaged client");
  await writeFile(file.path, file.contents);
}

const boot = await build({
  entryPoints: [join(root, "src/lib/appearance.ts")], bundle: true, write: false, format: "esm",
});
const { appearanceBoot } = await import("data:text/javascript;base64," +
  Buffer.from(boot.outputFiles[0].contents).toString("base64"));
await writeFile(join(ui, "boot.js"), appearanceBoot);
// The desktop entry does not import the Next layout. Keep its global rules
// and workspace base first, then follow actual shared component CSS imports.
const sheets = new Set([
  join(root, "src/app/globals.css"),
  join(root, "src/features/workspace/workspace.css"),
  ...Object.keys(compiled.metafile.inputs)
    .filter(name => name.endsWith(".css"))
    .map(name => resolve(desktop, name)),
]);
const css = await Promise.all([...sheets].map(path => readFile(path, "utf8")));
const styles = await postcss([tailwind({ base: root, optimize: true })]).process(
  css.join("\n") + '\n@source "../../desktop/dashboard.tsx";', { from: join(root, "src/app/globals.css") },
);
await writeFile(join(ui, "style.css"), styles.css);
for (const file of ["olivepace.svg", "google.png", "icon-192.png", "grove-morning.webp", "grove-evening.webp",
  "third-party-notices.txt"]) await copyFile(join(root, "public", file), join(ui, file));

for (const name of ["dashboard", "floating"]) {
  const main = name === "dashboard";
  const page = `<!doctype html>
<html lang="en" dir="ltr" data-palette="classic" data-theme="system">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OlivePace</title>
<script src="boot.js"></script>
<link rel="stylesheet" href="style.css">
</head>
<body><div id="root"></div>
${main && !electron ? '<script src="tauri.js"></script>' : ''}
<script src="${name}.js"></script>
</body></html>`;
  await writeFile(join(ui, main ? "index.html" : "floating.html"), page);
}

// Repackage the existing RGBA app icon. Keep generated formats out of the web bundle.
const png = await readFile(join(root, "public/icon-512.png"));
await writeFile(join(icons, "icon.png"), png);
const sizes = [16, 32, 48, 64, 128, 256];
const entries = await Promise.all(sizes.map((size) => sharp(png).resize(size, size).png().toBuffer()));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
for (const [i, bytes] of entries.entries()) {
  const pos = 6 + 16 * i;
  header[pos] = header[pos + 1] = sizes[i] % 256;
  header.writeUInt16LE(1, pos + 4);
  header.writeUInt16LE(32, pos + 6);
  header.writeUInt32LE(bytes.length, pos + 8);
  header.writeUInt32LE(offset, pos + 12);
  offset += bytes.length;
}
await writeFile(join(icons, "icon.ico"), Buffer.concat([header, ...entries]));
await writeFile(join(icons, "32x32.png"), entries[1]);
await writeFile(join(icons, "128x128.png"), entries[4]);
await writeFile(join(icons, "128x128@2x.png"), entries[5]);

if (electron) {
  await build({
    absWorkingDir: join(desktop, "electron"), tsconfig: "tsconfig.json",
    entryPoints: ["main.ts", "preload.ts"], platform: "node", target: "node24",
    // An independently configured build must never silently switch projects.
    define: { "process.env.OLIVEPACE_RELEASE_UPDATES": JSON.stringify(
      process.env.OLIVEPACE_RELEASE_UPDATES === "1" && !!url && !!publishable ? "1" : "0"
    ) },
    bundle: true, external: ["electron"], outdir: dest, outExtension: { ".js": ".cjs" },
  });
}
process.stdout.write("PASS  Packaged local assets, no development fixtures\n");
