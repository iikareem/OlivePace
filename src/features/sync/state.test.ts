import { expect, it } from "vitest";
import { emptyData, newTask } from "../workspace/model";
import { startFocus } from "../focus/actions";
import {
  acknowledge,
  enqueue,
  materialize,
  reconcile,
  onlyFirst,
  canStore,
  commitPayload,
  type Stored,
} from "./state";

const fresh = (): Stored => ({ owner: "demo", revision: 0, base: emptyData(), queue: [] });
it("keeps operations in order, preserving later changes on acknowledgement", () => {
  const a = enqueue(fresh(), { daily: 50 });
  const b = enqueue(a, { daily: 90 });
  expect(() => acknowledge(b, b.queue[1]!.id, 1)).toThrow();
  const c = acknowledge(b, b.queue[0]!.id, 1);
  expect(c.base.daily).toBe(50);
  expect(materialize(c).daily).toBe(90);
  expect(c.queue[0]?.id).toBe(b.queue[1]!.id);
});
it("retains offline edits on unrelated revisions, blocking conflicting clocks and wrong users", () => {
  const a = enqueue(fresh(), { tasks: [newTask("Study", "2026-07-10")] });
  const remote = { owner: a.owner, revision: 1, record: { ...a.base, daily: 20 }, serverMs: 0 };
  const b = reconcile(a, remote)!;
  expect(materialize(b)).toMatchObject({ daily: 20, tasks: [{ title: "Study" }] });
  expect(() => reconcile(a, { ...remote, owner: "other" })).toThrow();
  const running = enqueue(b, startFocus(b.base, null, 1000));
  const second = { ...remote, revision: 2, record: { ...b.base, ...startFocus(b.base, null, 2000) } };
  expect(reconcile(running, second)).toBeNull();
  expect(materialize(running).clock?.started).toBe(1000);
});
it("refuses a stale full restore even when it removes optional fields", () => {
  const pending = enqueue(fresh(), emptyData(), true);
  expect(reconcile(pending, { owner: "demo", revision: 2, record: emptyData(), serverMs: 0 })).toBeNull();
});
it("follows the winner of two online starts and preserves offline drafts", () => {
  const cache = fresh();
  const change = startFocus(cache.base, null, 1000);
  const pending = enqueue(cache, change, false, true);
  const other = {
    owner: cache.owner,
    revision: 1,
    record: { ...cache.base, ...startFocus(cache.base, null, 1200) },
    serverMs: 1300,
  };
  const result = reconcile(pending, other)!;
  expect(materialize(result).clock?.id).toBe(other.record.clock!.id);
  expect(result.queue).toHaveLength(0);
  expect(reconcile(enqueue(cache, change), other)).toBeNull();
  expect(reconcile(enqueue(pending, { daily: 80 }), other)).toBeNull();
});
it("keeps alert consent on this device and protects another tab's pending writes", () => {
  const base = fresh();
  const alerts = enqueue(base, { notifications: true });
  expect(alerts.queue).toHaveLength(0);
  expect(alerts.alerts).toBe(true);
  const edit = enqueue(alerts, { daily: 50 });
  expect(onlyFirst(edit).notifications).toBe(false);
  const competing = enqueue(base, { daily: 30 });
  expect(canStore(competing, alerts, edit)).toBe(false);
  expect(canStore(base, alerts, edit)).toBe(true);
  const ack = acknowledge(edit, edit.queue[0]!.id, 1);
  expect(canStore(edit, edit, ack)).toBe(true);
  expect(canStore(ack, base, edit)).toBe(false);
});
it("sends only affected fields after initial sync and retains cleared names", () => {
  const base = fresh();
  const initial = enqueue(base, { oneOff: { ...base.base.profile, duration: 30 } });
  expect(commitPayload(initial, onlyFirst(initial)).p_fields).toBeNull();
  const synced = acknowledge(initial, initial.queue[0]!.id, 1);
  const changed = enqueue(synced, { oneOff: undefined, daily: 60 });
  const payload = JSON.parse(JSON.stringify(commitPayload(changed, onlyFirst(changed))));
  expect(payload.p_fields).toEqual(["oneOff", "daily"]);
  expect(payload.p_record).toEqual({ daily: 60 });
});
