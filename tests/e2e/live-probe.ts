/**
 * Bundled in-memory by Selenium for the isolated loopback test only.
 * Uses the browser's authenticated client. No session material leaves the browser.
 */
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createStore, get } from "idb-keyval";
import type { Stored, Remote } from "../../src/features/sync/state";
import type { Data } from "../../src/features/workspace/model";

let client: SupabaseClient;
let origin: string;
let owner: string;
let writable: string | undefined;
let refused = false;
let change = -1;
let foreignEvent = false;
let receipt: Record<string, unknown> | undefined;
let expired = false;
const db = createStore("olivepace-v1", "records");

export function install(url: string, key: string) {
  origin = new URL(url).origin;
  if (location.origin !== "http://127.0.0.1:3100") throw new Error("Loopback only");
  // Observe only the outcome of the expiry check and the exact completed-session
  // operation needed for a real idempotency retry. Never capture request headers.
  const send = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input.toString(), location.href);
    if (target.origin !== origin) return send(input, init);
    const committing = /^\/rest\/v1\/rpc\/olive_commit(?:_v[0-9]+)?$/.test(target.pathname);
    if (committing) {
      const payload = typeof init?.body === "string" ? JSON.parse(init.body) : null;
      // The isolation check deliberately submits an empty, impossible revision.
      const rejectionProbe = payload?.p_revision === -1 && Object.keys(payload.p_record).length === 0;
      if (!writable || (!rejectionProbe && payload?.p_owner !== writable)) {
        refused = true;
        throw new Error("Test workspace protection");
      }
    }
    const result = await send(input, init);
    if (!writable && result.ok && /^\/rest\/v1\/rpc\/olive_read(?:_v[0-9]+)?$/.test(target.pathname)) {
      const remote = (await result.clone().json()) as Remote;
      const stored = remote.record ? undefined : await cached(remote.owner);
      const record = remote.record ?? (stored?.revision === remote.revision ? stored.base : null);
      if (record ? synthetic(record) : remote.revision === 0) writable = remote.owner;
      else refused = true;
    }
    if (target.pathname === "/auth/v1/verify" && !result.ok) {
      const body = await result.clone().json().catch(() => null);
      expired = body?.error_code === "otp_expired";
    }
    if (committing && result.ok && typeof init?.body === "string") {
      const body = JSON.parse(init.body);
      if (body.p_owner === owner && body.p_record?.clock === null && body.p_record?.history?.length) {
        receipt = body;
      }
    }
    return result;
  };
  client = createBrowserClient(origin, key, {
    isSingleton: false,
    auth: { flowType: "pkce", detectSessionInUrl: false, autoRefreshToken: false },
  });
}

export function refusedWorkspace() {
  return refused;
}

export function rejectedExpiredCode() {
  return expired;
}

export async function identity(email: string) {
  const { data, error } = await client.auth.getUser();
  const user = data?.user;
  if (error || !user?.email_confirmed_at || writable !== user.id ||
      user.email?.toLowerCase() !== email.toLowerCase()) return null;
  const { data: token } = await client.auth.getClaims();
  if (token?.claims.sub !== user.id ||
      !token.claims.amr?.some((item) => (typeof item === "string" ? item : item.method) === "otp")) return null;
  const profiles = await client.from("profiles").select("user_id").limit(2);
  if (profiles.error || profiles.data?.length !== 1 || profiles.data[0]?.user_id !== user.id) return null;
  owner = user.id;
  return owner;
}

// Google consent stays in the operator's own private window. A fresh sign-in
// plus an unpredictable task title proves that the callback reached this user.
export async function googleProof(start: number, title: string) {
  const { data: { user } } = await client.auth.getUser();
  if (user?.id !== owner || !user.identities?.some((identity) =>
    identity.provider === "google" && Date.parse(identity.last_sign_in_at ?? "") >= start)) return false;
  const profiles = await client.from("profiles").select("user_id").limit(2);
  const result = await client.rpc("olive_read_v4", { p_owner: owner });
  const remote = result.data as Remote;
  return profiles.data?.length === 1 && profiles.data[0]?.user_id === owner &&
    !result.error && remote?.owner === owner && remote.record?.tasks.some((task) => task.title === title);
}

export async function isolated(other: string) {
  if (!owner || owner === other) return false;
  const visible = await client.from("profiles").select("user_id").eq("user_id", other);
  const read = await client.rpc("olive_read_v4", { p_owner: other });
  // Even if the owner check regressed, an impossible revision cannot replace data.
  const write = await client.rpc("olive_commit_v4", {
    p_owner: other, p_revision: -1, p_operation: crypto.randomUUID(), p_record: {},
  });
  return !visible.error && visible.data.length === 0 &&
    read.error?.message === "Account mismatch" && write.error?.message === "Account mismatch";
}

export function watch(other?: string) {
  change = -1;
  foreignEvent = false;
  const filter = other ? "user_id=in.(" + owner + "," + other + ")" : "user_id=eq." + owner;
  return new Promise<boolean>((resolve) => {
    client.channel("qa-" + crypto.randomUUID())
      .on("postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter },
        (event) => {
          if (event.new.user_id === owner) change = Math.max(change, Number(event.new.revision));
          else foreignEvent = true;
        })
      .subscribe((state) => {
        if (state === "SUBSCRIBED") resolve(true);
        if (["TIMED_OUT", "CLOSED", "CHANNEL_ERROR"].includes(state)) resolve(false);
      });
  });
}

export function seen(revision: number) {
  return change >= revision;
}

export function privateEvents() {
  return !foreignEvent;
}

export async function replay(id: string) {
  const record = receipt?.p_record as Partial<Data> | undefined;
  if (!receipt || receipt.p_owner !== owner || record?.history?.[0]?.id !== id) return false;
  const result = await client.rpc("olive_commit_v4", receipt);
  return !result.error && result.data?.status === "replay";
}

const cached = (id: string) => get<Stored>(origin + ":account:" + id, db);

export async function bound(id: string) {
  return (await cached(id))?.owner === id && (await get(origin + ":last-verified", db)) === id;
}

export async function cleared(id: string) {
  return !(await cached(id)) && (await get(origin + ":last-verified", db)) !== id;
}

// The real controller retries queued operations before its first read on
// reconnect. Rebind the test observer only to this run's validated cache.
export async function resumeObserver(id: string) {
  const stored = await cached(id);
  if (navigator.onLine || !stored?.queue.length || !(await bound(id)) ||
      !synthetic(stored.base) || stored.queue.some((item) =>
        item.replace || !item.patch.tasks?.every((task) => task.title.startsWith("OP QA ")))) return false;
  owner = id;
  writable = id;
  return true;
}

export async function queued(id: string) {
  const stored = await cached(id);
  return stored?.owner === id && stored.queue.length > 0;
}

function synthetic(data: Data) {
  const tasks = new Set(data.tasks.map((t) => t.id));
  return [data.tasks, data.habits, data.goals].every((group) =>
    group.every((item) => item.title.startsWith("OP QA "))) &&
    (data.categories ?? []).every((item) => item.name.startsWith("OP QA ")) &&
    data.history.every((entry) => entry.intervals.every((i) => !!i.taskId && tasks.has(i.taskId))) &&
    !data.blocks.length && !data.inbox.length && !Object.keys(data.reviews).length &&
    !data.profiles.length && !data.clock && !data.oneOff && !data.layouts && data.profile.mode === "pomodoro" &&
    data.profile.duration === 25 && !data.profile.autoBreak && data.home === "today";
}

export async function snapshot(id = "") {
  const result = await client.rpc("olive_read_v4", { p_owner: owner });
  const remote = result.data as Remote;
  const local = await cached(owner);
  if (result.error || remote?.owner !== owner || !local || local.owner !== owner) return null;
  const doc = remote.record;
  const rows = doc?.history.filter((row) => row.id === id) ?? [];
  const intervals = rows[0]?.intervals ?? [];
  const saved = local.base.history.filter((row) => row.id === id);
  const localTotal = saved[0]?.intervals.reduce((sum, part) => sum + part.to - part.from, 0) ?? 0;
  const total = intervals.reduce((sum, part) => sum + part.to - part.from, 0);
  return {
    revision: remote.revision, serverMs: remote.serverMs, synchronized: !local.queue.length && local.revision === remote.revision,
    synthetic: !!doc && synthetic(doc), history: doc?.history.length ?? 0,
    clock: doc?.clock?.id ?? null, paused: doc?.clock?.since === null,
    count: rows.length, total, localTotal, saved: saved.length,
    split: intervals.length === 2 && intervals[0]!.to < intervals[1]!.from &&
      intervals.every((i) => i.to > i.from && i.taskId === intervals[0]!.taskId),
  };
}
