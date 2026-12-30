/** Local release signing for OlivePace. Only the public verification key belongs in Git. */
import { generateKeyPairSync, createPrivateKey, createPublicKey, createHash, sign, verify } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, URL } from "node:url";
import console from "node:console";
import process from "node:process";
import { Buffer } from "node:buffer";

const root = fileURLToPath(new URL("../", import.meta.url));
const desktop = join(root, "desktop", "electron");
const publicFile = join(desktop, "update-key.json");
const { version, olivepaceChannel } = JSON.parse(readFileSync(join(desktop, "package.json"), "utf8"));
const out = join(root, "artifacts", "desktop");
const privateFolder = resolve(process.env.LOCALAPPDATA ?? root, "OlivePace", "ReleaseSigning");
const secretFile = join(privateFolder, "publisher.dpapi");

// Use this Windows account's Data Protection API. No key in arguments, shell
// history, environment variables, console output or the release directory.
function protect(data, method) {
  const ps = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())",
    "$result=[System.Security.Cryptography.ProtectedData]::" + method +
      "($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Out.Write([Convert]::ToBase64String($result))",
  ].join(";");
  const exe = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const child = spawnSync(exe, ["-NoProfile", "-NonInteractive", "-Command", ps], {
    input: data.toString("base64"), windowsHide: true, timeout: 15000,
  });
  if (child.status !== 0 || !child.stdout?.length) throw new Error("Windows key protection failed");
  return Buffer.from(child.stdout.toString("ascii"), "base64");
}

function initialize() {
  if (existsSync(publicFile) || existsSync(secretFile)) throw new Error("Refusing to replace a publisher key");
  const pair = generateKeyPairSync("ed25519");
  const secret = pair.privateKey.export({ format: "der", type: "pkcs8" });
  const sealed = protect(secret, "Protect");
  if (!protect(sealed, "Unprotect").equals(secret)) throw new Error("Key storage test failed");
  secret.fill(0);
  const spki = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  mkdirSync(privateFolder, { recursive: true, mode: 0o700 });
  writeFileSync(secretFile, sealed, { flag: "wx", mode: 0o600 });
  writeFileSync(publicFile, JSON.stringify({ spki }, null, 2) + "\n", { flag: "wx" });
  console.log("PASS Local publisher key protected, public verification key ready");
}

async function signPackages() {
  const app = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (version !== app.version || !/^\d+\.\d+\.\d+$/.test(version) ||
      !["stable", "prerelease"].includes(olivepaceChannel)) throw new Error("Check package versions and release channel");
  const packages = {};
  let checksums = "";
  for (const target of ["win-x64.exe", "linux-x64.AppImage", "linux-x64.deb"]) {
    const name = "OlivePace-" + version + "-" + target;
    const file = join(out, name);
    const stat = lstatSync(file);
    if (!stat.isFile() || !stat.size || stat.size > 512 * 1024 * 1024) throw new Error("Invalid package");
    const hash = createHash("sha256");
    for await (const part of createReadStream(file)) hash.update(part);
    packages[target] = { size: stat.size, sha256: hash.digest("hex") };
    checksums += packages[target].sha256 + "  " + name + "\n";
  }
  const payload = Buffer.from(JSON.stringify({
    app: "app.olivepace.desktop", version, prerelease: olivepaceChannel === "prerelease", packages,
  }));
  const spki = JSON.parse(readFileSync(publicFile, "utf8")).spki;
  const key = createPublicKey({ key: Buffer.from(spki, "base64"), format: "der", type: "spki" });
  const secret = protect(readFileSync(secretFile), "Unprotect");
  const privateKey = createPrivateKey({ key: secret, format: "der", type: "pkcs8" });
  secret.fill(0);
  const signature = sign(null, payload, privateKey);
  if (!verify(null, payload, key, signature)) throw new Error("Publisher key mismatch");
  const directory = join(out, "release-" + version);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "SHA256SUMS.txt"), checksums);
  writeFileSync(join(directory, "olivepace-update.json"), JSON.stringify({
    payload: payload.toString("base64"), signature: signature.toString("base64"),
  }) + "\n");
  console.log("PASS Signed and verified update manifest for all three packages in", relative(root, directory));
}

const local = relative(root, privateFolder);
if (process.platform !== "win32" || !process.env.LOCALAPPDATA || !process.env.SystemRoot ||
    (!local.startsWith(".." + sep) && !isAbsolute(local)))
  throw new Error("Use the publisher's Windows account with private storage outside the checkout");
if (process.argv.length === 3 && process.argv[2] === "--init") initialize();
else if (process.argv.length === 2) await signPackages();
else throw new Error("Unknown release signing argument");
