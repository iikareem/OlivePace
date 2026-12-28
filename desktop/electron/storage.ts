import { app, safeStorage } from "electron";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function file(key: string) {
  if (!/^sb-[a-z0-9]{20}-auth-token(?:-user|-(?:flows-|flow-[a-zA-Z0-9_-]{8,64}-)?code-verifier)?$/.test(key))
    throw new Error("Unknown session key");
  return join(app.getPath("userData"), "credentials", key);
}

function requireVault() {
  if (!safeStorage.isEncryptionAvailable() ||
      (process.platform === "linux" && ["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend())))
    throw new Error("Unlock your OS credential store");
}

export function readSession(key: string) {
  const path = file(key);
  try {
    const encrypted = readFileSync(path);
    requireVault();
    const value = safeStorage.decryptString(encrypted);
    if (value.startsWith(key + "\n")) return value.slice(key.length + 1);
    throw new Error("Unknown credential");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
  }
  throw new Error("Credential unavailable");
}

export function writeSession(key: string, value: string | null) {
  const path = file(key);
  if (value === null) return rmSync(path, { force: true });
  if (typeof value !== "string" || !value || Buffer.byteLength(value) > 65536)
    throw new Error("Invalid session");
  requireVault();
  mkdirSync(join(app.getPath("userData"), "credentials"), { mode: 0o700, recursive: true });
  writeFileSync(path + ".new", safeStorage.encryptString(key + "\n" + value), { mode: 0o600 });
  renameSync(path + ".new", path);
}
