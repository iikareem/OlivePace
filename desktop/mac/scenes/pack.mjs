import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { mac, root } from "../resolve.ts";

const pictured = ["dawn", "morning", "sunset", "evening", "rain", "winter", "nile", "lavender", "cove", "desert"];
const source = (id) => id === "morning" ? join(root, "public/grove-morning.webp")
  : id === "evening" ? join(root, "public/grove-evening.webp")
  : join(mac, "scenes/art", `${id}.webp`);

export async function packScenes(out) {
  await mkdir(out, { recursive: true });
  for (const id of pictured) {
    if (id !== "morning" && id !== "evening") await copyFile(source(id), join(out, `${id}.webp`));
    await copyFile(join(mac, "scenes/art", `${id}-small.webp`), join(out, `${id}-small.webp`));
    await sharp(source(id)).resize(800, 1000).jpeg({ quality: 82 }).toFile(join(out, `mb-${id}.jpg`));
  }
}
