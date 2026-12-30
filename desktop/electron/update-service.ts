import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { KeyObject } from "node:crypto";
import type { UpdateState } from "../../src/lib/update-types";
import { discoverUpdate, installAppImage, newerVersion, stagePackage, verifyPackage, type Staged, type Target } from "./updates";

type Options = {
  folder: string;
  version: string;
  target?: Target;
  appImage?: string;
  key: KeyObject;
  previews: boolean;
  changed: (state: UpdateState) => void;
  applyWindows: (file: string) => Promise<void> | void;
  reveal: (file: string) => void;
  fetcher?: typeof fetch;
};

export class UpdateService {
  state: UpdateState;
  private disabled: string;
  private active?: AbortController;
  private staged?: Staged;
  private exiting = false;
  private cleaned = false;

  constructor(private options: Options) {
    this.disabled = join(options.folder, "automatic-updates-disabled");
    this.state = {
      version: options.version, phase: options.target ? "idle" : "unsupported",
      systemInstaller: options.target === "linux-x64.deb",
      automatic: !!options.target && !existsSync(this.disabled),
    };
  }

  private report(phase: UpdateState["phase"], next?: string) {
    this.state = { ...this.state, phase, next };
    this.options.changed(this.state);
  }

  private async discardInstalled(target: Target) {
    const { folder, version } = this.options;
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.startsWith("OlivePace-") || !entry.name.endsWith("-" + target)) continue;
      const previous = entry.name.slice("OlivePace-".length, -(1 + target.length));
      if (previous === version || newerVersion(version, previous)) {
        await unlink(join(folder, entry.name)).catch(() => {});
      }
    }
  }

  enable(value: boolean) {
    if (typeof value !== "boolean" || !this.options.target) throw new Error("Invalid update setting");
    if (value === this.state.automatic) return;
    mkdirSync(this.options.folder, { recursive: true, mode: 0o700 });
    if (value) unlinkSync(this.disabled);
    else writeFileSync(this.disabled, "off", { flag: "wx", mode: 0o600 });
    this.active?.abort();
    this.active = undefined;
    this.staged = undefined;
    this.state = { ...this.state, automatic: value };
    this.report("idle");
    if (value) void this.check();
  }

  async check(manual = false) {
    const { target, folder, version, previews, key, fetcher } = this.options;
    if (this.exiting || !target || this.active || (!manual && !this.state.automatic)) return;
    const job = new AbortController();
    this.active = job;
    this.report("checking");
    try {
      const found = await discoverUpdate(version, previews, key, target, job.signal, fetcher);
      if (!this.cleaned && !job.signal.aborted) {
        this.cleaned = true;
        await this.discardInstalled(target).catch(() => {});
      }
      job.signal.throwIfAborted();
      if (!found) {
        this.staged = undefined;
        this.report("current");
        return;
      }
      const { release, asset } = found;
      this.report("downloading", release.version);
      const file = await stagePackage(folder, release, target, asset, job.signal, fetcher);
      job.signal.throwIfAborted();
      this.staged = { file, asset, version: release.version };
      this.report(target === "linux-x64.deb" ? "manual" : "ready", release.version);
    } catch {
      if (!job.signal.aborted) {
        if (this.staged) this.report(target === "linux-x64.deb" ? "manual" : "ready", this.staged.version);
        else this.report("error");
      }
    } finally {
      if (this.active === job) this.active = undefined;
    }
  }

  async showPackage() {
    if (this.options.target !== "linux-x64.deb" || !this.staged) return;
    const { file, asset } = this.staged;
    try {
      await verifyPackage(file, asset);
      this.options.reveal(file);
    } catch {
      this.staged = undefined;
      this.report("error");
    }
  }

  async quit(safe: boolean) {
    if (this.exiting) return;
    this.exiting = true;
    this.active?.abort();
    if (!safe || !this.staged) return;
    const { file, asset } = this.staged;
    const { target, appImage, applyWindows } = this.options;
    try {
      if (target === "win-x64.exe") {
        await verifyPackage(file, asset);
        await applyWindows(file);
      } else if (target === "linux-x64.AppImage" && appImage) {
        await installAppImage(appImage, file, asset);
      }
    } catch {
      // A changed package or an OS restriction must never prevent normal exit.
      // The next check retries without relaxing the verification rules.
    }
  }
}
