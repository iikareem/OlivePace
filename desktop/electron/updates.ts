import { createHash, randomUUID, verify, type KeyObject } from "node:crypto";
import { createReadStream, constants } from "node:fs";
import { chmod, copyFile, lstat, mkdir, open, rename, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, posix, win32 } from "node:path";

export type Target = "win-x64.exe" | "linux-x64.AppImage" | "linux-x64.deb";
export type Release = { version: string; prerelease: boolean };
export type Asset = { size: number; sha256: string };
export type Staged = { file: string; asset: Asset; version: string };
const repo = "zaitounish/OlivePace";
const maxSize = 512 * 1024 * 1024;
const hosts = new Set(["api.github.com", "github.com", "release-assets.githubusercontent.com",
  "objects.githubusercontent.com", "github-releases.githubusercontent.com"]);
const numeric = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

const managedImage = /^OlivePace(?:-\d+\.\d+\.\d+-linux-x64)?\.AppImage$/;

export function installedTarget(input: {
  official: boolean; packaged: boolean; platform: string; arch: string; exe: string;
  localAppData?: string; appDir?: string; appImage?: string;
}): Target | undefined {
  if (!input.official || !input.packaged || input.arch !== "x64") return;
  const { platform, exe, localAppData, appDir, appImage } = input;
  if (platform === "win32" && localAppData && win32.isAbsolute(localAppData)) {
    const installed = win32.join(localAppData, "Programs", "OlivePace", "OlivePace.exe");
    if (exe.toLowerCase() === installed.toLowerCase()) return "win-x64.exe";
  }
  if (platform === "linux") {
    if (exe === "/opt/OlivePace/olivepace") return "linux-x64.deb";
    if (appDir && appImage && posix.isAbsolute(appDir) && posix.isAbsolute(appImage) &&
      exe === posix.join(appDir, "olivepace") && managedImage.test(posix.basename(appImage))) return "linux-x64.AppImage";
  }
}

export function newerVersion(candidate: string, current: string) {
  if (!numeric.test(candidate) || !numeric.test(current)) return false;
  const a = candidate.split(".").map(Number);
  const b = current.split(".").map(Number);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i]! > b[i]!;
  }
  return false;
}

export function chooseRelease(items: unknown, current: string, includePreviews: boolean) {
  if (!Array.isArray(items) || !numeric.test(current)) throw new Error("Invalid release list");
  let result: Release | undefined;
  for (const item of items) {
    if (!item || item.draft !== false || typeof item.prerelease !== "boolean" ||
      (!includePreviews && item.prerelease) || typeof item.tag_name !== "string" || !item.tag_name.startsWith("v")) continue;
    const version = item.tag_name.slice(1);
    if (newerVersion(version, result?.version ?? current)) result = { version, prerelease: item.prerelease };
  }
  return result;
}

// The release list is a discovery mechanism only. Trust the publisher's pinned
// public key, never download commands, URLs, filenames or keys from metadata.
export function verifyManifest(value: unknown, key: KeyObject, release: Release, target: Target): Asset {
  const envelope = value as { payload: string; signature: string };
  if (typeof envelope?.payload !== "string" || typeof envelope.signature !== "string" ||
    envelope.payload.length > 16384 || envelope.signature.length > 128 || key.asymmetricKeyType !== "ed25519")
    throw new Error("Invalid release manifest");
  const data = Buffer.from(envelope.payload, "base64");
  const signature = Buffer.from(envelope.signature, "base64");
  if (signature.length !== 64 || !verify(null, data, key, signature)) throw new Error("Untrusted update");
  const manifest = JSON.parse(data.toString("utf8"));
  const asset = manifest?.packages?.[target];
  if (manifest?.app !== "app.olivepace.desktop" || manifest.version !== release.version ||
    manifest.prerelease !== release.prerelease || !Number.isSafeInteger(asset?.size) ||
    asset.size <= 0 || asset.size > maxSize || typeof asset.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(asset.sha256)) throw new Error("Mismatched release");
  return { size: asset.size, sha256: asset.sha256 };
}

export async function fetchTrusted(address: string, signal: AbortSignal, fetcher = fetch) {
  let url = new URL(address);
  for (let step = 0; step < 5; step++) {
    signal.throwIfAborted();
    if (url.protocol !== "https:" || !hosts.has(url.hostname) || url.username || url.password || url.port)
      throw new Error("Invalid update origin");
    const response = await fetcher(url, {
      signal, redirect: "manual", credentials: "omit", cache: "no-store",
      headers: { "User-Agent": "OlivePace-Desktop", "Accept-Encoding": "identity" },
    });
    if (response.status === 200 && response.body) return response;
    await response.body?.cancel();
    const next = response.headers.get("location");
    if (!next || ![301, 302, 303, 307, 308].includes(response.status)) throw new Error("Update unavailable");
    url = new URL(next, url);
  }
  throw new Error("Too many redirects");
}

async function* bytes(response: Response, limit: number) {
  const reader = response.body!.getReader();
  let received = 0;
  try {
    if (Number(response.headers.get("content-length")) > limit) throw new Error("Large response");
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      received += value.length;
      if (received > limit) throw new Error("Large update");
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function metadata(address: string, signal: AbortSignal, limit: number, fetcher: typeof fetch): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  const timed = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  for await (const data of bytes(await fetchTrusted(address, timed, fetcher), limit)) chunks.push(data);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function base(release: Release) {
  if (!numeric.test(release.version)) throw new Error("Invalid version");
  return "https://github.com/" + repo + "/releases/download/v" + release.version + "/";
}

export async function discoverUpdate(version: string, previews: boolean, key: KeyObject, target: Target,
  signal: AbortSignal, fetcher = fetch) {
  const releases = await metadata("https://api.github.com/repos/" + repo + "/releases?per_page=20",
    signal, 2 * 1024 * 1024, fetcher);
  const release = chooseRelease(releases, version, previews);
  if (!release) return;
  const manifest = await metadata(base(release) + "olivepace-update.json", signal, 24576, fetcher);
  return { release, asset: verifyManifest(manifest, key, release, target) };
}

export async function verifyPackage(file: string, asset: Asset) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size !== asset.size) throw new Error("Invalid update size");
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  if (digest.digest("hex") !== asset.sha256) throw new Error("Invalid update digest");
}

export async function stagePackage(folder: string, release: Release, target: Target, asset: Asset,
  signal: AbortSignal, fetcher = fetch) {
  const name = "OlivePace-" + release.version + "-" + target;
  const url = base(release) + name;
  const file = join(folder, name);
  signal.throwIfAborted();
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    await verifyPackage(file, asset);
    return file;
  } catch { /* Missing or damaged cache. Only reuse bytes that match a signed digest. */ }
  const temp = join(folder, randomUUID() + ".partial");
  const stream = await open(temp, "wx", 0o600);
  try {
    try {
      const timed = AbortSignal.any([signal, AbortSignal.timeout(45 * 60_000)]);
      for await (const data of bytes(await fetchTrusted(url, timed, fetcher), asset.size)) {
        signal.throwIfAborted();
        await stream.writeFile(data);
      }
      await stream.sync();
    } finally {
      await stream.close();
    }
    await verifyPackage(temp, asset);
    signal.throwIfAborted();
    await rename(temp, file);
    return file;
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export async function installAppImage(current: string, file: string, asset: Asset) {
  const stat = await lstat(current);
  if (!isAbsolute(current) || !managedImage.test(basename(current)) || !stat.isFile() ||
    (process.getuid && stat.uid !== process.getuid())) throw new Error("AppImage not writable");
  // Copy onto the destination filesystem first. A failed copy or verification
  // leaves the previous executable in place, including on an external volume.
  const next = join(dirname(current), ".olivepace-" + randomUUID() + ".AppImage");
  await copyFile(file, next, constants.COPYFILE_EXCL);
  try {
    await verifyPackage(next, asset);
    await chmod(next, 0o755);
    await rename(next, current);
  } finally {
    await unlink(next).catch(() => {});
  }
}
