import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "esbuild";

export const mac = dirname(fileURLToPath(import.meta.url));
export const desktop = resolve(mac, "..");
export const root = resolve(desktop, "..");
export const dist = join(mac, "dist");
const src = join(root, "src");
const shared = join(mac, "shared");

const instead: Record<string, string> = {
  "@/lib/supabase/browser": join(desktop, "client.ts"),
  "@/lib/supabase/config": join(desktop, "client.ts"),
  "next/image": join(desktop, "image.tsx"),
};

const within = (dir: string, path: string) => {
  const rest = relative(dir, path);
  return rest.startsWith("..") || isAbsolute(rest) ? undefined : rest;
};
const file = (path: string) => ["", ".ts", ".tsx"].map((end) => path + end).find((name) => existsSync(name) && statSync(name).isFile());

// shared/ lies over src/. Whoever asks for a file of src/, an unchanged file of
// src/ included, gets the Mac copy when there is one, so two never load together.
export function locate(id: string, importer?: string) {
  if (instead[id]) return instead[id];
  const wanted = id.startsWith("@/") ? join(src, id.slice(2))
    : /^\.{1,2}\//.test(id) && importer ? resolve(dirname(importer), id) : undefined;
  if (!wanted) return;
  const rest = within(src, wanted) ?? within(shared, wanted);
  if (rest === undefined) return;
  return file(join(shared, rest)) ?? file(join(src, rest));
}

export const overlay: Plugin = {
  name: "mac-shared",
  setup(build) {
    build.onResolve({ filter: /^(@\/|\.{1,2}\/|next\/image$)/ }, ({ path, importer }) => {
      const found = locate(path, importer);
      return found ? { path: found } : undefined;
    });
  },
};

export const originals: Record<string, string> = JSON.parse(readFileSync(join(shared, "originals.json"), "utf8"));

// Takes the inputs of an esbuild metafile and the directory they are relative to.
export function checkCopies(inputs: Record<string, unknown>, base: string) {
  const names = new Set(Object.keys(inputs).map((name) => relative(root, resolve(base, name)).split(sep).join("/")));
  const twice = Object.values(originals).filter((name) => names.has(`src/${name}`));
  if (twice.length) throw new Error(`The Mac app has its own copy of ${twice.join(", ")}`);
}
