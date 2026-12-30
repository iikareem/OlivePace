import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { UpdateService } from "../../desktop/electron/update-service";
import {
  chooseRelease, fetchTrusted, installAppImage, newerVersion, stagePackage, verifyManifest, verifyPackage, installedTarget,
} from "../../desktop/electron/updates";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const data = Buffer.from("synthetic release");
const hash = createHash("sha256").update(data).digest("hex");
const version = "0.2.2";
const target = "win-x64.exe";
const release = { version, prerelease: true };
const asset = { size: data.length, sha256: hash };
const manifest = { app: "app.olivepace.desktop", ...release, packages: { [target]: asset } };

it("limits unattended replacement to official, installed desktop locations", () => {
  const win = { official: true, packaged: true, arch: "x64", platform: "win32", localAppData: "C:\\User",
    exe: "C:\\User\\Programs\\OlivePace\\OlivePace.exe" };
  expect(installedTarget(win)).toBe("win-x64.exe");
  expect(installedTarget({ ...win, official: false })).toBeUndefined();
  expect(installedTarget({ ...win, packaged: false })).toBeUndefined();
  expect(installedTarget({ ...win, exe: "C:\\Other\\OlivePace.exe" })).toBeUndefined();
  const linux = { ...win, platform: "linux", exe: "/opt/OlivePace/olivepace" };
  expect(installedTarget(linux)).toBe("linux-x64.deb");
  const image = { ...linux, exe: "/mount/olivepace", appDir: "/mount", appImage: "/home/a/OlivePace.AppImage" };
  expect(installedTarget(image)).toBe("linux-x64.AppImage");
  expect(installedTarget({ ...image, appImage: "Other.AppImage" })).toBeUndefined();
  expect(installedTarget({ ...image, appImage: "/tmp/Other.AppImage" })).toBeUndefined();
  expect(installedTarget({ ...image, appImage: "/home/a/OlivePace-0.2.1-linux-x64.AppImage" })).toBe("linux-x64.AppImage");
  expect(installedTarget({ ...image, arch: "arm64" })).toBeUndefined();
});

function signed(value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value));
  return { payload: bytes.toString("base64"), signature: sign(null, bytes, privateKey).toString("base64") };
}

it("prefers the newest compatible release without downgrades or draft updates", () => {
  const versions = [
    { tag_name: "v0.2.10", draft: false, prerelease: true },
    { tag_name: "v0.3.0", draft: true, prerelease: false },
    { tag_name: "v0.2.4", draft: false, prerelease: false },
    { tag_name: "v0.2.5-rc.1", draft: false, prerelease: false },
  ];
  expect(chooseRelease(versions, "0.2.1", true)?.version).toBe("0.2.10");
  expect(chooseRelease(versions, "0.2.1", false)?.version).toBe("0.2.4");
  expect(chooseRelease(versions, "0.2.10", true)).toBeUndefined();
  expect(newerVersion("1.0.0", "0.99.99")).toBe(true);
  for (const bad of ["0.2.1", "0.2.0", ".2.3", "00.2.3", "1.2.3/evil", "9e9.1.1", "1.1.1\n"]) {
    expect(newerVersion(bad, "0.2.1")).toBe(false);
  }
});

it("checks the pinned release signature, app, version, channel, platform and size", () => {
  const ok = signed(manifest);
  expect(verifyManifest(ok, publicKey, release, target)).toEqual(asset);
  const verify = (value: unknown) => verifyManifest(value, publicKey, release, target);
  expect(() => verify({ ...ok, payload: signed({ ...manifest, version: "0.2.3" }).payload })).toThrow();
  expect(() => verifyManifest(ok, generateKeyPairSync("ed25519").publicKey, release, target)).toThrow();
  expect(() => verifyManifest(ok, publicKey, release, "linux-x64.AppImage")).toThrow();
  for (const patch of [{ app: "other" }, { version: "0.2.1" }, { prerelease: false },
    { packages: { [target]: { ...asset, size: 900_000_000 } } }]) {
    expect(() => verify(signed({ ...manifest, ...patch }))).toThrow();
  }
});

it("refuses untrusted download redirects without contacting their destinations", async () => {
  for (const location of ["http://github.com/file", "https://github.com.example.org/file",
    "https://name:pass@github.com/file", "https://127.0.0.1/file", "https://github.com:8080/file"]) {
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { location } }));
    await expect(fetchTrusted("https://github.com/zaitounish/OlivePace", new AbortController().signal, fetcher)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});

const roots: string[] = [];
async function directory() {
  const folder = await mkdtemp(join(tmpdir(), "olivepace-update-test-"));
  roots.push(folder);
  return folder;
}
afterEach(async () => {
  for (const dir of roots.splice(0)) await rm(dir, { recursive: true, force: true });
});

it("streams verified data once, then rechecks the local file before applying", async () => {
  const dir = await directory();
  const fetcher = vi.fn(async () => new Response(data));
  const file = await stagePackage(dir, release, target, asset, new AbortController().signal, fetcher);
  expect(await readFile(file)).toEqual(data);
  expect(await stagePackage(dir, release, target, asset, new AbortController().signal, fetcher)).toBe(file);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await writeFile(file, data.toString().toUpperCase());
  await expect(verifyPackage(file, asset)).rejects.toThrow();
});

it("discards corrupt, truncated, oversized and cancelled downloads", async () => {
  const dir = await directory();
  for (const value of [data.toString().toUpperCase(), "only", data.toString() + "!"]) {
    await expect(stagePackage(dir, release, target, asset, new AbortController().signal,
      async () => new Response(value))).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  }
  await expect(stagePackage(dir, release, target, asset, AbortSignal.abort(),
    async () => new Response(data))).rejects.toThrow();
  expect(await readdir(dir)).toEqual([]);
});

it("only replaces an AppImage after verifying the replacement again", async () => {
  const dir = await directory();
  const current = join(dir, "OlivePace-0.2.1-linux-x64.AppImage");
  const next = join(dir, "next.AppImage");
  const old = Buffer.from("\x7fELF\x02\x01\x01\x00AI\x02old binary");
  const fresh = Buffer.concat([old, data]);
  const wanted = { size: fresh.length, sha256: createHash("sha256").update(fresh).digest("hex") };
  await writeFile(current, old, { mode: 0o755 });
  await writeFile(next, data);
  await expect(installAppImage(current, next, wanted)).rejects.toThrow();
  expect(await readFile(current)).toEqual(old);
  await writeFile(next, fresh);
  await installAppImage(current, next, wanted);
  expect(await readFile(current)).toEqual(fresh);
});

function service(dir: string, fetcher: typeof fetch, target: "win-x64.exe" | "linux-x64.deb" = "win-x64.exe") {
  const run = vi.fn();
  const show = vi.fn();
  const engine = new UpdateService({
    folder: dir, version: "0.2.1", previews: true, key: publicKey, target, fetcher,
    applyWindows: run, reveal: show, changed: vi.fn(),
  });
  return { run, show, engine };
}

function provider() {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === "api.github.com") return Response.json([{ tag_name: "v" + version, draft: false, prerelease: true }]);
    if (url.pathname.endsWith("olivepace-update.json")) return Response.json(signed({
      ...manifest, packages: { ...manifest.packages, "linux-x64.deb": asset },
    }));
    return new Response(data);
  });
}

it("checks once, stages automatically and applies only during a safe quit", async () => {
  const api = provider();
  const { run, engine } = service(await directory(), api);
  await Promise.all([engine.check(), engine.check()]);
  expect(api).toHaveBeenCalledTimes(3);
  expect(engine.state).toMatchObject({ phase: "ready", next: version });
  expect(run).not.toHaveBeenCalled();
  await engine.quit(false);
  expect(run).not.toHaveBeenCalled();
  const safe = service(await directory(), api);
  await safe.engine.check();
  await safe.engine.quit(true);
  expect(safe.run).toHaveBeenCalledOnce();
});

it("persists opt-out, prevents an automatic request and declines a changed installer", async () => {
  const dir = await directory();
  const api = provider();
  await service(dir, api).engine.enable(false);
  const { run, engine } = service(dir, api);
  expect(engine.state.automatic).toBe(false);
  await engine.check();
  expect(api).not.toHaveBeenCalled();
  await engine.check(true);
  expect(engine.state.phase).toBe("ready");
  await writeFile(join(dir, "OlivePace-0.2.2-win-x64.exe"), "modified after download");
  await engine.quit(true);
  expect(run).not.toHaveBeenCalled();
});

it("hands a verified Debian file to the user and never launches a privileged installer", async () => {
  const { run, show, engine } = service(await directory(), provider(), "linux-x64.deb");
  await engine.check();
  expect(engine.state.phase).toBe("manual");
  await engine.showPackage();
  expect(show).toHaveBeenCalledOnce();
  await engine.quit(true);
  expect(run).not.toHaveBeenCalled();
});

it("keeps failed checks retryable, without claiming the app is current", async () => {
  const api = provider();
  api.mockResolvedValueOnce(new Response(null, { status: 503 }));
  const { engine } = service(await directory(), api);
  await engine.check();
  expect(engine.state.phase).toBe("error");
  await engine.check(true);
  expect(engine.state.phase).toBe("ready");
});

it("cancels an in-flight update on opt-out without exposing a partial file", async () => {
  const dir = await directory();
  const api = provider();
  const pending = Promise.withResolvers<Response>();
  api.mockImplementationOnce(() => pending.promise);
  const { engine, run } = service(dir, api);
  const attempt = engine.check();
  await engine.enable(false);
  pending.resolve(Response.json([{ tag_name: "v" + version, draft: false, prerelease: true }]));
  await attempt;
  expect(engine.state).toMatchObject({ automatic: false, phase: "idle" });
  expect(api).toHaveBeenCalledTimes(1);
  await engine.quit(true);
  expect(run).not.toHaveBeenCalled();
});

it("discards only installer copies already included in the current version", async () => {
  const dir = await directory();
  const files = ["OlivePace-0.2.1-win-x64.exe", "OlivePace-0.1.1-win-x64.exe",
    "OlivePace-0.2.3-win-x64.exe", "other.exe", "OlivePace-0.1.1-linux-x64.deb"];
  for (const name of files) await writeFile(join(dir, name), data);
  const { engine } = service(dir, provider());
  await engine.check();
  const remaining = await readdir(dir);
  expect(remaining).toEqual(expect.arrayContaining(files.slice(2)));
  expect(remaining).not.toContain(files[0]);
  expect(remaining).not.toContain(files[1]);
});

it("does not report the app as current when a newer release has no signed manifest", async () => {
  const api = provider();
  api.mockResolvedValueOnce(Response.json([{ tag_name: "v" + version, draft: false, prerelease: true }]));
  api.mockResolvedValueOnce(new Response(null, { status: 404 }));
  const { run, engine } = service(await directory(), api);
  await engine.check();
  await engine.quit(true);
  expect(engine.state.phase).toBe("error");
  expect(run).not.toHaveBeenCalled();
});
