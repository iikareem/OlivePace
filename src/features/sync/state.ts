import { equivalent } from "../workspace/changes";
import { restorableItems } from "../data/backup";
import { dataSchema } from "../data/schema";
import { quiet } from "../focus/sounds";
import type { Data } from "../workspace/model";

export type Remote = { owner: string; revision: number; record: Data | null; serverMs: number };
export type Pending = {
  id: string;
  captured: number;
  patch: Partial<Data>;
  replace?: boolean;
  onlineStart?: boolean;
};
export const cacheFormat = 4;
export type Stored = {
  owner: string;
  revision: number;
  base: Data;
  queue: Pending[];
  alerts?: boolean;
  device?: string;
  rejected?: boolean;
  format?: 2 | 3 | typeof cacheFormat;
};

export function materialize(cache: Stored): Data {
  return cache.queue.reduce(
    (record, item) => (item.replace ? (item.patch as Data) : { ...record, ...item.patch }),
    cache.base,
  );
}

export function enqueue(
  cache: Stored,
  changes: Partial<Data>,
  replace = false,
  onlineStart = false,
): Stored {
  const { notifications, ...patch } = changes;
  const alerts = replace ? false : (notifications ?? cache.alerts);
  if (!replace && !Object.keys(patch).length) return { ...cache, alerts };
  const operation = {
    id: crypto.randomUUID(),
    captured: Date.now(),
    patch: replace ? { ...patch, notifications: false } : patch,
    replace,
    onlineStart,
  };
  return { ...cache, alerts, queue: [...cache.queue, operation] };
}

function compatible(before: Data, after: Data) {
  if (!dataSchema.safeParse(after).success) return false;
  return (
    !after.inventory.some((id) => !before.inventory.includes(id)) ||
    restorableItems(after, before.inventory).length === after.inventory.length
  );
}

export function stageChange(
  cache: Stored,
  patch: Partial<Data>,
  replace = false,
  onlineStart = false,
): Stored | null {
  const previous = materialize(cache);
  const next = replace ? (patch as Data) : { ...previous, ...patch };
  if (!compatible(cache.rejected ? cache.base : previous, next)) return null;
  if (cache.rejected) {
    // A rejected operation never committed. Supersede it with the corrected
    // snapshot in one durable write, retaining the original base revision.
    const fixed = enqueue({ ...cache, queue: [], rejected: false }, next, true);
    return { ...fixed, alerts: replace ? false : (patch.notifications ?? cache.alerts) };
  }
  return enqueue(cache, patch, replace, onlineStart);
}

// IndexedDB is shared by every tab on this device. A stale view must never
// replace another tab's unsent queue, even when neither tab can reach the server.
export function canStore(saved: Stored | undefined, previous: Stored | undefined, next: Stored) {
  if (!saved) return true;
  if (saved.owner !== next.owner || saved.revision > next.revision) return false;
  if (!saved.queue.length) return true;
  const known = new Set([...(previous?.queue ?? []), ...next.queue].map((op) => op.id));
  return saved.queue.every((op) => known.has(op.id));
}

export function acknowledge(cache: Stored, id: string, revision: number): Stored {
  const head = cache.queue[0];
  if (head?.id !== id || revision !== cache.revision + 1) throw new Error("Invalid acknowledgement");
  const base = materialize({ ...cache, queue: [head] });
  return { ...cache, revision, base, queue: cache.queue.slice(1) };
}

// A form can submit more than the fields the user actually edited. Merge at
// the control level for independent settings, never for a clock or its history.
const preferences = new Set<keyof Data>([
  "language", "theme", "palette", "floatingDisplay", "zone", "weekLocale", "daily",
  "home", "rewards", "shortcuts", "alertDevice", "audio", "layouts", "planView", "insightGroup", "insightChart",
]);

function mergeControls<T extends object>(before: T, local: T, remote: T): T | null {
  const result = { ...remote };
  const fields = new Set([...Object.keys(before), ...Object.keys(local)] as (keyof T)[]);
  for (const key of fields) {
    if (equivalent(before[key], local[key])) continue;
    if (!equivalent(remote[key], before[key]) && !equivalent(remote[key], local[key])) return null;
    result[key] = local[key];
  }
  return result;
}

function rebasePreferences(patch: Partial<Data>, before: Data, remote: Data) {
  for (const key of Object.keys(patch) as (keyof Data)[]) {
    if (!preferences.has(key)) continue;
    if (equivalent(patch[key], before[key]) || equivalent(patch[key], remote[key])) {
      delete patch[key];
    } else if (!equivalent(before[key], remote[key])) {
      if (key === "audio" && patch.audio && remote.audio) {
        const audio = mergeControls(before.audio ?? quiet, patch.audio, remote.audio);
        if (!audio) return false;
        patch.audio = audio;
      } else if (key === "layouts" && patch.layouts && remote.layouts) {
        const layouts = mergeControls(before.layouts ?? {}, patch.layouts, remote.layouts);
        if (!layouts) return false;
        patch.layouts = layouts;
      } else return false;
    }
  }
  return true;
}

// Plan removal is soft. A missing ID implies replacement, which needs an
// explicit choice. Preserve one side's ordering and anchor the other side's
// additions after the preceding shared ID. Never guess between edits to a row.
function mergePlanRows<T extends { id: string }>(before: T[], local: T[], remote: T[]): T[] | null {
  if (equivalent(before, remote)) return local;
  if (equivalent(before, local)) return remote;
  const original = new Map(before.map(row => [row.id, row]));
  const order = (rows: T[]) => rows.map(row => row.id).filter(id => original.has(id));
  const here = order(local), there = order(remote);
  if (here.length !== before.length || there.length !== before.length) return null;
  const previous = [...original.keys()];
  const reordered = !equivalent(here, previous);
  if (reordered && !equivalent(there, previous) && !equivalent(there, here)) return null;
  const primary = reordered ? local : remote;
  const secondary = reordered ? remote : local;
  const merged = new Map(primary.map(row => [row.id, row]));
  const additions = new Map<string, T[]>();
  let anchor = "";
  for (const row of secondary) {
    const existing = merged.get(row.id);
    if (!existing) {
      const list = additions.get(anchor) ?? [];
      list.push(row);
      additions.set(anchor, list);
      continue;
    }
    anchor = row.id;
    const prior = original.get(row.id);
    if (equivalent(row, prior) || equivalent(existing, row)) continue;
    if (!equivalent(existing, prior)) return null;
    merged.set(row.id, row);
  }
  const result = additions.get("") ?? [];
  for (const [id, row] of merged) {
    result.push(row);
    for (const addition of additions.get(id) ?? []) result.push(addition);
  }
  return result;
}

// Concurrent edits to unrelated fields can safely commute. A timer, its
// intervals and the finish effects always travel in the same transaction.
export function reconcile(cache: Stored, remote: Remote): Stored | null {
  if (cache.owner !== remote.owner) throw new Error("Account mismatch");
  if (remote.revision <= cache.revision || !remote.record) return cache;
  const first = cache.queue[0];
  if (
    cache.queue.length === 1 &&
    first?.onlineStart &&
    !cache.base.clock &&
    first.patch.clock &&
    remote.record.clock &&
    !first.replace &&
    Math.abs(remote.serverMs - first.patch.clock.started) < 5000
  ) {
    return { ...cache, base: remote.record, revision: remote.revision, queue: [] };
  }
  // Both devices may open at midnight. The ID of a generated task is local
  // until accepted. Retain the accepted row, including subsequent check-ins.
  const additions = first?.patch.tasks;
  if (
    cache.queue.length === 1 &&
    first &&
    !first.replace &&
    Object.keys(first.patch).length === 1 &&
    additions &&
    additions.length > cache.base.tasks.length &&
    cache.base.tasks.every((task, i) => equivalent(task, additions[i]))
  ) {
    const keys = new Set(remote.record.tasks.map((t) => t.template + "/" + t.occurrence));
    const generated = additions.slice(cache.base.tasks.length);
    if (
      generated.every(
        (t) => t.template && t.occurrence && !t.done && keys.has(t.template + "/" + t.occurrence),
      )
    ) {
      return { ...cache, base: remote.record, revision: remote.revision, queue: [] };
    }
  }
  // An automatic transition is identified by its predecessor, not the random
  // ID or exact wall-clock time assigned by each visible device.
  const incoming = remote.record.clock;
  const candidate = first?.patch.clock;
  if (
    cache.queue.length === 1 &&
    !first?.replace &&
    candidate?.previousId &&
    candidate.previousId === cache.base.clock?.id &&
    incoming?.previousId === candidate.previousId &&
    candidate.phase === incoming.phase &&
    incoming.phase !== cache.base.clock.phase
  ) {
    return { ...cache, base: remote.record, revision: remote.revision, queue: [] };
  }
  const changed = new Set<keyof Data>();
  for (const item of cache.queue) {
    if (item.replace) return null;
    for (const key of Object.keys(item.patch) as Array<keyof Data>) changed.add(key);
  }
  if (changed.has("history") || changed.has("clock")) {
    changed.add("clock");
    changed.add("history");
  }
  for (const field of changed) {
    if (field === "tasks" || field === "categories") continue;
    if (!preferences.has(field) && !equivalent(cache.base[field], remote.record[field])) return null;
  }
  let previous = remote.record;
  let original = cache.base;
  const queue: Pending[] = [];
  for (const op of cache.queue) {
    const patch = { ...op.patch };
    if (!rebasePreferences(patch, original, previous)) return null;
    if (patch.categories) {
      const merged = mergePlanRows(original.categories ?? [], patch.categories, previous.categories ?? []);
      if (!merged) return null;
      patch.categories = merged;
    }
    if (patch.tasks) {
      const merged = mergePlanRows(original.tasks, patch.tasks, previous.tasks);
      if (!merged) return null;
      patch.tasks = merged;
    }
    original = { ...original, ...op.patch };
    if (!Object.keys(patch).length) continue;
    const next = { ...previous, ...patch };
    // A task move and a timer started elsewhere cannot be ordered reliably
    // while offline. Keep both drafts instead of assigning time by guesswork.
    if ((patch.tasks || patch.clock) && next.clock?.phase === "focus" && next.clock.taskId) {
      const task = next.tasks.find((t) => t.id === next.clock!.taskId);
      if (task?.categoryId !== next.clock.categoryId) return null;
    }
    if (!compatible(previous, next)) return null;
    queue.push({ ...op, patch });
    previous = next;
  }
  return { ...cache, base: remote.record, revision: remote.revision, queue };
}

export function resolveConflict(cache: Stored, remote: Remote, version: "server" | "local") {
  if (!remote.record || remote.owner !== cache.owner) return null;
  const accepted: Stored = {
    owner: cache.owner,
    base: remote.record,
    revision: remote.revision,
    queue: [],
    device: cache.device,
    alerts: cache.alerts,
    format: cache.format,
  };
  if (version === "server") return accepted;
  const local = stageChange(accepted, materialize(cache), true);
  return local ? { ...local, alerts: cache.alerts } : null;
}

export function onlyFirst(cache: Stored) {
  return materialize({ ...cache, queue: cache.queue.slice(0, 1) });
}

// Only initial saves and restores require the entire record. Optional fields
// deliberately cleared to undefined are still named in the field mask.
export function commitPayload(cache: Stored, record: Data) {
  const operation = cache.queue[0]!;
  const fields =
    cache.revision > 0 && !operation.replace ? (Object.keys(operation.patch) as (keyof Data)[]) : null;
  return {
    p_owner: cache.owner,
    p_revision: cache.revision,
    p_operation: operation.id,
    p_fields: fields,
    p_record: fields ? Object.fromEntries(fields.map((key) => [key, record[key]])) : record,
  };
}
