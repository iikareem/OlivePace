import { equivalent } from "../workspace/changes";
import { restorableItems } from "../data/backup";
import { dataSchema } from "../data/schema";
import type { Data } from "../workspace/model";

export type Remote = { owner: string; revision: number; record: Data | null; serverMs: number };
export type Pending = {
  id: string;
  captured: number;
  patch: Partial<Data>;
  replace?: boolean;
  onlineStart?: boolean;
};
export type Stored = {
  owner: string;
  revision: number;
  base: Data;
  queue: Pending[];
  alerts?: boolean;
  device?: string;
  rejected?: boolean;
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
    if (!equivalent(cache.base[field], remote.record[field])) return null;
  }
  let previous = remote.record;
  for (const op of cache.queue) {
    const next = { ...previous, ...op.patch };
    if (!compatible(previous, next)) return null;
    previous = next;
  }
  return { ...cache, base: remote.record, revision: remote.revision };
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
