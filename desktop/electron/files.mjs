import { readdir, writeFile } from "node:fs/promises";
import { join, relative as relativePath } from "node:path";

// Pass the installed file inventory to the NSIS compiler. This file is created
// after asar packaging and must never be copied into the renderer.
export default async ({ appOutDir, electronPlatformName }) => {
  if (electronPlatformName !== "win32") return;
  const items = await readdir(appOutDir, { withFileTypes: true, recursive: true });
  const files = [], folders = [];
  for (const entry of items) {
    const relative = relativePath(appOutDir, join(entry.parentPath, entry.name));
    if (!/^[\w .\\-]+$/.test(relative) || relative.includes("..")) throw new Error("Unexpected file path");
    const path = '"$INSTDIR\\' + relative + '"';
    if (entry.isDirectory()) folders.push("RMDir " + path);
    else if (entry.isFile()) files.push("Delete " + path);
    else throw new Error("Unsupported installer entry");
  }
  await writeFile(join(appOutDir, "../uninstall-files.nsh"), [...files, ...folders.reverse()].join("\n") + "\n");
};
