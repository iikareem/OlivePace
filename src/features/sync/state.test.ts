import { expect, it } from "vitest";
import { recurring } from "../planning/planning";
import { createCategory, assignCategory, moveTasks } from "../planning/categories";
import { emptyData, newTask } from "../workspace/model";
import { autoAdvance, startFocus } from "../focus/actions";
import { quiet } from "../focus/sounds";
import {
  acknowledge,
  enqueue,
  materialize,
  reconcile,
  onlyFirst,
  canStore,
  stageChange,
  commitPayload,
  type Stored,
} from "./state";

const fresh = (): Stored => ({ owner: "demo", revision: 0, base: emptyData(), queue: [] });
it("merges simultaneous settings edits across web and desktop and keeps a conflicting choice for review", () => {
  const cache = fresh();
  cache.base.audio = quiet;
  cache.base.alertDevice = crypto.randomUUID();
  const device = crypto.randomUUID();
  const web = enqueue(cache, { daily: 45, home: "today", rewards: "minimal", audio: { ...quiet, short: "wood" },
    alertDevice: cache.base.alertDevice, theme: "dark" });
  const remote = {
    owner: cache.owner, revision: 1, serverMs: 0,
    record: { ...cache.base, home: "focus" as const, audio: { ...quiet, volume: 35 }, alertDevice: device,
      theme: "dark" as const, floatingDisplay: "minimal" as const },
  };
  const result = reconcile(web, remote)!;
  expect(materialize(result)).toMatchObject({
    home: "focus", daily: 45, audio: { short: "wood", volume: 35 }, alertDevice: device,
    theme: "dark", floatingDisplay: "minimal",
  });
  expect(commitPayload(result, onlyFirst(result)).p_fields?.sort()).toEqual(["audio", "daily"]);
  expect(reconcile(enqueue(cache, { theme: "dark" }), remote)?.queue).toHaveLength(0);
  expect(reconcile(enqueue(cache, { theme: "light" }), remote)).toBeNull();
  expect(reconcile(enqueue(cache, { audio: { ...quiet, volume: 5 } }), remote)).toBeNull();
});

it("preserves unrelated queued edits when two devices initialize the same settings", () => {
  const cache = fresh();
  const web = enqueue(enqueue(cache, { language: "en", theme: "system" }), { palette: "lavender" });
  const server = { ...cache.base, language: "en" as const, theme: "system" as const, daily: 120 };
  const next = reconcile(web, { owner: cache.owner, revision: 1, record: server, serverMs: 0 })!;
  expect(next.queue).toHaveLength(1);
  expect(next.queue[0]?.id).toBe(web.queue[1]?.id);
  expect(materialize(next)).toMatchObject({ palette: "lavender", daily: 120, language: "en" });
});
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

it("keeps invalid changes out of the queue and replaces a rejected draft on correction", () => {
  const original = fresh();
  expect(stageChange(original, { blocks: [{ id: "b", title: "Early", from: -1, to: 8000 }] })).toBeNull();
  expect(original.queue).toHaveLength(0);
  const rejected = { ...enqueue(original, { daily: 50 }), rejected: true };
  const fixed = stageChange(rejected, { theme: "dark" })!;
  expect(fixed.queue).toHaveLength(1);
  expect(fixed.queue[0]!.id).not.toBe(rejected.queue[0]!.id);
  expect(materialize(fixed)).toMatchObject({ daily: 50, theme: "dark" });
  expect(materialize(stageChange(rejected, emptyData(), true)!)).toEqual(emptyData());
});

it("checks each rebased operation for broken links before storing the draft", () => {
  const d = fresh();
  const task = newTask("Plan", "2026-01-01");
  d.base.tasks = [task];
  const active = enqueue(d, startFocus(d.base, task.id, 1000));
  const pending = enqueue(active, { clock: null, selected: null });
  const remote = { owner: d.owner, revision: 1, record: emptyData(), serverMs: 3000 };
  expect(reconcile(pending, remote)).toBeNull();
  expect(materialize(pending).tasks).toHaveLength(1);
});

it("does not silently rebase spending onto corrected history", () => {
  const d = fresh();
  d.base.history = [
    {
      id: "s",
      mode: "manual",
      day: "2026-01-01",
      finished: 30000000,
      intervals: [{ taskId: null, from: 0, to: 30000000 }],
    },
  ];
  const local = stageChange(d, { inventory: ["clay"], pot: "clay" })!;
  expect(reconcile(local, { owner: d.owner, revision: 1, record: emptyData(), serverMs: 0 })).toBeNull();
});

it("follows the first automatic transition by its predecessor, including from a break", () => {
  let d = fresh();
  d.base.profile = { ...d.base.profile, autoBreak: true, autoFocus: true };
  Object.assign(d.base, startFocus(d.base, null, 1000));
  for (const now of [1501000, 1801000]) {
    const client = enqueue(d, autoAdvance(d.base, now + 10)!);
    const server = { ...d.base, ...autoAdvance(d.base, now) };
    const result = reconcile(client, {
      owner: d.owner,
      revision: d.revision + 1,
      record: server,
      serverMs: now,
    });
    expect(result?.queue).toHaveLength(0);
    expect(materialize(result!).clock!.id).toEqual(server.clock!.id);
    d = result!;
  }
  expect(materialize(d).history).toHaveLength(1);
});
it("adopts a matching scheduled occurrence and its completion from the first device", () => {
  const state = fresh();
  const task = { ...newTask("Repeat", "2026-05-01"), repeat: "daily" as const };
  state.base.tasks = [task];
  const phone = stageChange(state, { tasks: recurring(state.base.tasks, "2026-05-02") })!;
  const desktop = recurring(state.base.tasks, "2026-05-02");
  desktop[1] = { ...desktop[1]!, done: true, completed: "2026-05-02" };
  const winner = reconcile(phone, {
    owner: state.owner,
    revision: 1,
    record: { ...state.base, tasks: desktop },
    serverMs: 1,
  })!;
  expect(winner.queue).toHaveLength(0);
  expect(materialize(winner).tasks).toEqual(desktop);
  const next = stageChange(winner, { daily: 65 })!;
  expect(acknowledge(next, next.queue[0]!.id, 2).base.daily).toBe(65);
});

it("does not silently attach an offline task move to another device's new running allocation", () => {
  const cache = fresh();
  const a = createCategory("School", 0), b = createCategory("Personal", 0);
  const task = { ...newTask("Study", ""), ...assignCategory(a) };
  cache.base = { ...cache.base, categories: [a, b], tasks: [task] };
  const moved = enqueue(cache, moveTasks(cache.base, [task.id], b.id, 1500));
  const running = { ...cache.base, ...startFocus(cache.base, task.id, 1000) };
  expect(reconcile(moved, { owner: cache.owner, revision: 1, record: running, serverMs: 2000 })).toBeNull();
  const start = enqueue(cache, startFocus(cache.base, task.id, 1000));
  expect(reconcile(start, { owner: cache.owner, revision: 1, record: materialize(moved), serverMs: 2000 })).toBeNull();
  expect(materialize(moved).tasks[0]?.categoryId).toBe(b.id);
});

it("rebases independent category edits and task moves without replacing another device's order", () => {
  const cache = fresh();
  const a = createCategory("Reading", 10), b = createCategory("Work", 10), c = createCategory("Home", 10);
  const first = { ...newTask("First", ""), ...assignCategory(a) };
  const second = { ...newTask("Second", ""), ...assignCategory(b) };
  cache.base = { ...cache.base, categories: [a, b, c], tasks: [first, second] };
  const edit = enqueue(cache, { categories: [{ ...a, description: "Study", updatedAt: 20 }, b, c] });
  const move = enqueue(edit, moveTasks(materialize(edit), [first.id], c.id, 30));
  const remote = { owner: cache.owner, revision: 1, serverMs: 100, record: {
    ...cache.base, categories: [c, { ...b, icon: "coffee" as const, updatedAt: 40 }, a],
    tasks: [{ ...second, title: "Changed elsewhere" }, first],
  } };
  const merged = reconcile(move, remote)!;
  expect(merged.queue.map(q=>q.id)).toEqual(move.queue.map(q=>q.id));
  expect(materialize(merged).categories).toMatchObject([{id:c.id},{id:b.id,icon:"coffee"},{id:a.id, description:"Study"}]);
  expect(materialize(merged).tasks).toMatchObject([{id:second.id,title:"Changed elsewhere"},{id:first.id,categoryId:c.id}]);
  expect(reconcile(move, { ...remote, record: { ...remote.record, tasks: [second, { ...first, ...assignCategory(b) }] } })).toBeNull();
  expect(reconcile(move, { ...remote, record: { ...remote.record, categories: [c,b,{...a,description:"Different"}] } })).toBeNull();
  expect(reconcile(enqueue(cache, {categories: [b,c,a]}), remote)).toBeNull();
});

it("keeps both independently added categories and rejects duplicate names across devices", () => {
  const cache = fresh();
  cache.base.categories = [];
  const a = createCategory("Personal work", 10), b = createCategory("Work", 11);
  const added = enqueue(cache, { categories: [a] });
  const remote = { owner: cache.owner, revision: 1, serverMs: 100, record: { ...cache.base, categories: [b] } };
  expect(materialize(reconcile(added, remote)!).categories?.map(c => c.id).sort()).toEqual([a.id,b.id].sort());
  const duplicate = createCategory(" personal   WORK ", 12);
  expect(reconcile(added, { ...remote, record: { ...remote.record, categories: [duplicate] } })).toBeNull();
});
