import { desktopHost, navigate } from "@/lib/desktop";
import { z } from "zod";
import { browserClient } from "@/lib/supabase/browser";
import { emptyData, type Data } from "../workspace/model";
import { dataSchema } from "../data/schema";
import {
  acknowledge,
  cacheFormat,
  commitPayload,
  stageChange,
  materialize,
  onlyFirst,
  reconcile,
  resolveConflict,
  type Remote,
  type Stored,
} from "./state";
import { adjustClock } from "./clock-source";
import { upgradeLegacyQueue } from "./category-upgrade";
import { loadCache, rememberAccount, saveCache, unbindAccount } from "./cache";

const revision = z.int().nonnegative();
const snapshotSchema = z.object({
  owner: z.uuid(),
  revision,
  record: dataSchema.nullable(),
  serverMs: z.int().nonnegative(),
});
const receiptSchema = z.object({ status: z.enum(["ok", "replay", "conflict"]), revision });

export type Status =
  | "loading"
  | "syncing"
  | "synced"
  | "offline"
  | "migration"
  | "error"
  | "expired"
  | "conflict"
  | "storage"
  | "invalid"
  | "rejected";
export type View = { status: Status; device?: string; data?: Data; pending: boolean; remote?: Remote };

export class AccountSync {
  private client = browserClient();
  private cache?: Stored;
  private remote?: Remote;
  private writing = false;
  private disposed = false;
  private device: string = crypto.randomUUID();
  private verified = false;
  private expired = false;
  private unsubscribe?: () => void;
  private again = false;
  private retries = 0;
  private retryTimer?: number;
  private channel?: ReturnType<typeof this.client.channel>;
  private storageFailed = false;
  private saving = Promise.resolve();
  private poll?: number;
  private tab?: BroadcastChannel;

  constructor(
    private owner: string,
    private render: (view: View) => void,
  ) {}

  private status(status: Status) {
    if (this.disposed) return;
    if (this.cache?.rejected && status !== "invalid") status = "rejected";
    if (this.expired) status = "expired";
    this.render({
      device: this.device,
      status: this.storageFailed && !["expired", "conflict"].includes(status) ? "storage" : status,
      data:
        this.cache && !this.expired
          ? { ...materialize(this.cache), notifications: !!this.cache.alerts }
          : undefined,
      pending: !!this.cache?.queue.length,
      remote: this.remote,
    });
  }

  private store(cache: Stored) {
    const previous = this.cache;
    cache = { ...cache, device: this.device };
    this.cache = cache;
    this.saving = this.saving.then(async () => {
      if (this.disposed) return;
      try {
        await saveCache(cache, previous);
        this.storageFailed = false;
      } catch {
        this.storageFailed = true;
        this.status("storage");
      }
    });
    return this.saving;
  }

  private expire = () => {
    if (this.disposed) return;
    this.expired = true;
    this.verified = false;
    this.status("expired");
    void unbindAccount(this.owner).catch(() => {
      this.storageFailed = true;
    });
  };

  async start(onlineIdentity: boolean) {
    try {
      if (onlineIdentity) await rememberAccount(this.owner);
      const cached = await loadCache(this.owner);
      if (this.disposed) return;
      if (cached?.owner === this.owner) {
        dataSchema.parse(materialize(cached));
        this.cache = cached;
        this.device = cached.device ?? this.device;
      }
    } catch {
      this.storageFailed = true;
    }
    if (this.disposed) return;
    const {
      data: { subscription },
    } = this.client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session && session.user.id !== this.owner)) this.expire();
    });
    this.unsubscribe = () => subscription.unsubscribe();
    this.status(navigator.onLine ? "syncing" : "offline");
    window.addEventListener("online", this.reconnect);
    window.addEventListener("offline", this.disconnect);
    document.addEventListener("visibilitychange", this.wake);
    if ("BroadcastChannel" in window) {
      this.tab = new BroadcastChannel("olivepace:" + this.owner);
      this.tab.onmessage = (event) => {
        if (event.data === "signout") {
          this.stop();
          navigate("/sign-in");
        } else void this.sync();
      };
    }
    this.watchChanges(false);
    await this.sync();
  }

  private watchChanges(connected: boolean) {
    clearInterval(this.poll);
    // Read the lightweight revision more often only while the stream is down.
    this.poll = window.setInterval(this.wake, connected ? 60_000 : 8_000);
  }

  private wake = () => {
    if (!document.hidden || desktopHost() || this.cache?.base.clock) void this.sync();
  };
  private reconnect = () => {
    this.verified = false;
    void this.sync();
  };
  private disconnect = () => {
    this.verified = false;
    this.status(this.remote ? "conflict" : "offline");
  };

  private async verify() {
    const {
      data: { user },
      error,
    } = await this.client.auth.getUser();
    if (error && (!error.status || error.status === 429 || error.status >= 500)) throw error;
    if (!user?.email_confirmed_at || user.id !== this.owner) {
      this.expire();
      return false;
    }
    this.verified = true;
    if (!this.channel && !this.disposed) {
      this.channel = this.client
        .channel("olivepace-" + this.owner, { config: { postgres_changes_options: { wait: true } } })
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "profiles", filter: "user_id=eq." + this.owner },
          (message) => {
            if (message.new.user_id === this.owner && Number(message.new.revision) > (this.cache?.revision ?? 0))
              void this.sync();
          },
        )
        .subscribe((state) => {
          if (this.disposed || this.expired) return;
          const connected = state === "SUBSCRIBED";
          this.watchChanges(connected);
          // Cover changes between the initial read and actual replication, and
          // changes missed while a suspended browser or desktop rejoined.
          if (connected) void this.sync();
        });
    }
    return true;
  }

  private async fetchRemote() {
    const requested = Date.now();
    const { data, error } = await this.client.rpc("olive_read_v4", {
      p_since: this.cache?.format === cacheFormat ? this.cache.revision : null,
      p_owner: this.owner,
      p_device: this.device,
      p_alerts: this.cache?.alerts ?? null,
    });
    if (error) throw error;
    const remote: Remote = snapshotSchema.parse(data);
    if (remote.owner !== this.owner) throw new Error("Account mismatch");
    adjustClock(remote.serverMs, requested);
    const localRevision = this.cache?.revision ?? 0;
    if (remote.revision < localRevision || (remote.revision > localRevision && !remote.record))
      throw new Error("Inconsistent server version");
    return remote;
  }

  private applyRemote(remote: Remote) {
    if (this.disposed || this.expired) return;
    // A matching v2/v3 revision can still lack IDs or planning fields.
    // Refresh its base once, keeping every pending local operation.
    const cached = this.cache;
    const next = cached
      ? cached.format !== cacheFormat && remote.revision === cached.revision && remote.record
        ? upgradeLegacyQueue(cached, remote.record, remote.serverMs)
        : reconcile(cached, remote)
      : { owner: this.owner, revision: remote.revision, base: remote.record ?? { ...emptyData(), categories: [] }, queue: [] };
    if (next === null) {
      this.remote = remote;
      this.status("conflict");
    } else if (next !== cached || cached?.format !== cacheFormat) void this.store({ ...next, format: cacheFormat });
  }

  update = (patch: Partial<Data>, replace = false) => {
    if (this.disposed || this.expired || !this.cache || this.remote) return;
    const immediateStart = !!(
      navigator.onLine &&
      this.verified &&
      !this.cache.queue.length &&
      !this.cache.base.clock &&
      patch.clock?.phase === "focus" &&
      !replace
    );
    const record = stageChange(this.cache, patch, replace, immediateStart);
    if (!record) {
      this.status("invalid");
      return;
    }
    void this.store(record);
    this.status(navigator.onLine ? "syncing" : "offline");
    void this.sync();
  };

  resolve = (version: "server" | "local") => {
    if (!this.remote?.record || !this.cache) return;
    const next = resolveConflict(this.cache, this.remote, version);
    if (!next) {
      this.status("conflict");
      return;
    }
    this.remote = undefined;
    void this.store(next);
    this.status(navigator.onLine ? "syncing" : "offline");
    void this.sync();
  };

  private async rejectDraft() {
    if (!this.cache || this.disposed || this.expired) return;
    await this.store({ ...this.cache, rejected: true });
    this.status("rejected");
  }

  retry = async () => {
    if (this.expired || this.disposed) return;
    if (this.cache?.rejected) await this.store({ ...this.cache, rejected: false });
    if (this.storageFailed && this.cache) {
      await this.store(this.cache);
      if (this.verified)
        try {
          await rememberAccount(this.owner);
        } catch {
          this.storageFailed = true;
        }
    }
    await this.sync();
  };

  sync = async () => {
    if (this.disposed || this.expired || this.remote) return;
    if (this.cache?.rejected) {
      this.status("rejected");
      return;
    }
    if (!navigator.onLine) {
      this.disconnect();
      return;
    }
    if (this.writing) {
      this.again = true;
      return;
    }
    this.writing = true;
    clearTimeout(this.retryTimer);
    try {
      if (!this.verified && !(await this.verify())) return;
      if (this.disposed || this.expired) return;
      // Hydrate the fields missing from an older cache at a known revision.
      // A lost receipt can mean we reach that revision only after a replay.
      const upgrade = this.cache && this.cache.format !== cacheFormat && this.cache.queue.length
        ? await this.fetchRemote() : undefined;
      if (upgrade?.record && upgrade.revision === this.cache?.revision) {
        this.applyRemote(upgrade);
        if (this.remote) return;
      }
      // Replay the exact ID before reconciling. A lost response can mean the
      // operation already committed, including a completed session and rewards.
      for (;;) {
        while (!this.disposed && !this.expired && this.cache?.queue.length) {
          const current = this.cache;
          const op = current.queue[0]!;
          await this.saving;
          if (this.disposed || this.expired) return;
          const parsed = dataSchema.safeParse(onlyFirst(current));
          if (!parsed.success) {
            await this.rejectDraft();
            return;
          }
          const payload = commitPayload(current, parsed.data);
          const { data, error, status } = await this.client.rpc("olive_commit_v4", payload);
          if (error) {
            if (error.code === "PGRST202") throw error;
            if (status >= 400 && status < 500 && ![401, 403, 408, 425, 429].includes(status)) {
              await this.rejectDraft();
              return;
            }
            throw error;
          }
          if (this.disposed || this.expired) return;
          const receipt = receiptSchema.parse(data);
          if (receipt.status === "conflict") {
            const remote = await this.fetchRemote();
            if (remote.revision <= current.revision || !remote.record)
              throw new Error("Stale remote state");
            this.applyRemote(remote);
            if (this.remote) return;
            continue;
          }
          await this.store(acknowledge(this.cache, op.id, receipt.revision));
          if (receipt.status === "replay" && upgrade?.record && upgrade.revision === receipt.revision) {
            this.applyRemote(upgrade);
            if (this.remote) return;
          }
          this.tab?.postMessage("refresh");
        }
        if (this.disposed || this.expired) return;
        this.applyRemote(await this.fetchRemote());
        if (this.remote || !this.cache?.queue.length) break;
      }
      if (!this.remote) {
        await this.saving;
        this.retries = 0;
        this.status(this.cache?.queue.length ? "syncing" : "synced");
      }
    } catch (error) {
      this.verified = false;
      if (error && typeof error === "object" && "code" in error && error.code === "PGRST202") {
        this.status("migration");
        return;
      }
      this.status(navigator.onLine ? "error" : "offline");
      if (!this.disposed && navigator.onLine) {
        this.retryTimer = window.setTimeout(this.sync, Math.min(60_000, 1500 * 2 ** this.retries++));
      }
    } finally {
      this.writing = false;
      if (this.again) {
        this.again = false;
        if (this.verified) void this.sync();
      }
    }
  };

  flush() {
    return this.saving;
  }

  canUpdate() {
    return this.verified && !this.disposed && !this.expired && !this.storageFailed &&
      !this.writing && !this.remote && !!this.cache && !this.cache.queue.length &&
      !this.cache.rejected && !this.cache.base.clock;
  }

  stop(signingOut = false) {
    this.disposed = true;
    this.unsubscribe?.();
    clearTimeout(this.retryTimer);
    clearInterval(this.poll);
    if (signingOut) this.tab?.postMessage("signout");
    this.tab?.close();
    window.removeEventListener("online", this.reconnect);
    window.removeEventListener("offline", this.disconnect);
    document.removeEventListener("visibilitychange", this.wake);
    if (this.channel) void this.client.removeChannel(this.channel);
    return this.saving;
  }
}
