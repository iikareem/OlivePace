import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { migrationNames, migrations, prepareDatabase } from "./fixture";
import { afterAll, beforeAll, expect, it } from "vitest";
import { purchase, rewardsFor } from "../../src/features/garden/rewards";
import { quiet } from "../../src/features/focus/sounds";
import { boundaryKey } from "../../src/features/focus/alerts";
import { finishFocus, startFocus } from "../../src/features/focus/actions";
import { pauseClock, resumeClock, minute, readClock, totalTime } from "../../src/features/focus/clock";
import { decodeBackup, encodeBackup } from "../../src/features/data/backup";
import {
  acknowledge,
  commitPayload,
  materialize,
  onlyFirst,
  reconcile,
  resolveConflict,
  stageChange,
  type Stored,
} from "../../src/features/sync/state";
import { assignCategory, createCategory } from "../../src/features/planning/categories";
import { emptyData, newTask } from "../../src/features/workspace/model";

const db = new PGlite();
const a = "11000000-0000-4000-8000-000000000001";
const b = "22000000-0000-4000-8000-000000000002";
async function impersonate(owner: string) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
}

beforeAll(() => prepareDatabase(db), 30000);
afterAll(async () => db.close());

it("checks publication, trigger and RLS catalogs and detects removed protection", async () => {
  const query = readFileSync("tests/database/readiness.sql", "utf8");
  const inspect = async () => (await db.query(query)).rows[0];
  expect(await inspect()).toEqual({
    private_rls: true, profile_rls: true, profile_trigger: true, rpc_grants: true, realtime: true,
  });
  await db.exec("begin");
  try {
    await db.exec("alter table olivepace.tasks disable row level security");
    expect(await inspect()).toMatchObject({ private_rls: false });
  } finally {
    await db.exec("rollback");
  }
  expect(await inspect()).toMatchObject({ private_rls: true });
});

it("creates exactly one profile per confirmed ID and denies anonymous or cross-account access", async () => {
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1,now()),($2,null)", [a, b]);
  expect((await db.query("select user_id from profiles where user_id in ($1,$2)", [a, b])).rows).toEqual([
    { user_id: a },
  ]);
  await db.query("update auth.users set email_confirmed_at=now() where id in ($1,$2)", [a, b]);
  await db.query("update auth.users set email_confirmed_at=now() where id in ($1,$2)", [a, b]);
  expect(
    (await db.query("select user_id from profiles where user_id in ($1,$2)", [a, b])).rows,
  ).toHaveLength(2);
  await db.exec("set role anon");
  await expect(db.query("select * from profiles")).rejects.toThrow();
  await expect(db.query("select public.olive_read()")).rejects.toThrow();
  await db.exec("set role authenticated");
  await impersonate(a);
  expect((await db.query("select user_id from profiles")).rows).toEqual([{ user_id: a }]);
  await expect(db.query("update profiles set theme='dark'")).rejects.toThrow();
});

async function save(owner: string, rev: number, op: string, payload: unknown) {
  const result = await db.query<{ value: { status: string; revision: number } }>(
    "select public.olive_commit($1,$2,$3,$4::jsonb) as value",
    [owner, rev, op, JSON.stringify(payload)],
  );
  return result.rows[0]!.value;
}
async function read() {
  return (
    await db.query<{
      value: { owner: string; revision: number; record: ReturnType<typeof emptyData> | null };
    }>("select public.olive_read() as value")
  ).rows[0]!.value;
}

async function newOwner() {
  const owner = crypto.randomUUID();
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1,now())", [owner]);
  await db.exec("set role authenticated");
  await impersonate(owner);
  return owner;
}
it("saves an owner-scoped workspace once and rejects stale writes and links", async () => {
  const b = await newOwner(),
    a = await newOwner();
  const initial = emptyData();
  const task = newTask("Synthetic task", "2026-05-10");
  initial.tasks = [task];
  const op = crypto.randomUUID();
  await expect(save(b, 0, op, initial)).rejects.toThrow();
  expect(await save(a, 0, op, initial)).toMatchObject({ status: "ok", revision: 1 });
  expect(await save(a, 0, op, initial)).toMatchObject({ status: "replay", revision: 1 });
  expect(await save(a, 0, crypto.randomUUID(), emptyData())).toMatchObject({ status: "conflict" });
  expect((await read()).record?.tasks[0]).toEqual(task);
  await impersonate(b);
  expect(await read()).toMatchObject({ owner: b, revision: 0, record: null });
  const other = emptyData();
  other.tasks = [{ ...newTask("Child", "2026-05-10"), parent: task.id }];
  await expect(save(b, 0, crypto.randomUUID(), other)).rejects.toThrow();
  expect((await read()).revision).toBe(0);
  await expect(db.query("select * from olivepace.tasks")).rejects.toThrow();
  await impersonate(a);
});

it("serializes racing starts, a remote pause, resume, break, retry and linked habit sources", async () => {
  const owner = await newOwner();
  const day = "2026-05-10",
    t = +new Date(day + "T09:00:00");
  const base = emptyData();
  const habitId = crypto.randomUUID();
  base.habits = [
    { id: habitId, title: "Practice", days: [0, 1, 2], target: 2, checks: [day], rest: [], since: day },
  ];
  const task = { ...newTask("Portfolio", day), habits: [habitId] };
  base.tasks = [task];
  const one = { ...base, ...startFocus(base, task.id, t) };
  const two = { ...base, ...startFocus(base, task.id, t) };
  const starts = await Promise.all([one, two].map((d) => save(owner, 0, crypto.randomUUID(), d)));
  expect(starts.map((r) => r.status).sort()).toEqual(["conflict", "ok"]);
  const phone = (await read()).record!;
  expect(phone.clock!.id).toBe((starts[0]!.status === "ok" ? one : two).clock!.id);
  phone.clock = pauseClock(phone.clock!, t + 10 * minute);
  await save(owner, 1, crypto.randomUUID(), phone);
  const desktop = (await read()).record!;
  expect(readClock(desktop.clock!, t + 15 * minute).remaining).toBe(15 * minute);
  desktop.clock = resumeClock(desktop.clock!, t + 15 * minute);
  await save(owner, 2, crypto.randomUUID(), desktop);
  Object.assign(desktop, finishFocus(desktop, t + 30 * minute, true));
  const op = crypto.randomUUID();
  expect(await save(owner, 3, op, desktop)).toMatchObject({ status: "ok", revision: 4 });
  expect(await save(owner, 3, op, desktop)).toMatchObject({ status: "replay", revision: 4 });
  const final = (await read()).record!;
  expect(final.history).toHaveLength(1);
  expect(totalTime(final.history[0]!.intervals)).toBe(25 * minute);
  expect(final.clock!.phase).toBe("break");
  expect(final.tasks[0]!.done).toBe(false);
  const duplicate = { ...final.history[0]!, id: crypto.randomUUID() };
  await expect(
    save(owner, 4, crypto.randomUUID(), { ...final, history: [...final.history, duplicate] }),
  ).rejects.toThrow("Overlapping");
  expect((await read()).revision).toBe(4);
  Object.assign(final, finishFocus(final, t + 35 * minute));
  Object.assign(final, startFocus(final, task.id, t + 35 * minute));
  Object.assign(final, finishFocus(final, t + 36 * minute));
  await save(owner, 4, crypto.randomUUID(), final);
  await db.exec("reset role");
  const counts = await db.query(
    "select manual,count(*)::int sources from olivepace.habit_checkins join olivepace.habit_sources using(user_id,habit_id,local_date) where user_id=$1 group by manual",
    [owner],
  );
  expect(counts.rows).toEqual([{ manual: true, sources: 2 }]);
});

it("restores data to the current owner once and deletes only a confirmed account", async () => {
  const del = (owner: string, confirmation: string) =>
    db.query("select public.olive_delete_account($1,$2) as deleted", [owner, confirmation]);
  const first = await newOwner();
  const before = emptyData();
  before.tasks = [newTask("Fixture", "2026-05-10")];
  await save(first, 0, crypto.randomUUID(), before);
  const next = await newOwner();
  const restored = decodeBackup(encodeBackup(before));
  await save(next, 0, crypto.randomUUID(), restored);
  await save(next, 1, crypto.randomUUID(), restored);
  expect((await read()).record?.tasks).toEqual(before.tasks);
  await expect(del(first, "OlivePace")).rejects.toThrow();
  await expect(del(next, "")).rejects.toThrow();
  await db.exec("set role anon");
  await expect(del(next, "OlivePace")).rejects.toThrow();
  await db.exec("set role authenticated");
  expect((await del(next, "OlivePace")).rows).toEqual([{ deleted: true }]);
  await expect(read()).rejects.toThrow();
  await impersonate(first);
  expect((await read()).record).toEqual(before);
  await db.exec("reset role");
  for (const table of [
    "auth.users",
    "public.profiles",
    "olivepace.tasks",
    "olivepace.preferences",
    "olivepace.sync_operations",
  ]) {
    const col = table === "auth.users" ? "id" : "user_id";
    expect((await db.query("select 1 from " + table + " where " + col + "=$1", [next])).rows).toHaveLength(
      0,
    );
  }
});

it("credits each source once, checks cosmetic spending and posts corrections atomically", async () => {
  const owner = await newOwner();
  const day = "2026-05-10",
    start = +new Date(day + "T08:00");
  const record = emptyData();
  record.weekLocale = "ar-EG";
  const goal = crypto.randomUUID();
  record.goals = [
    {
      id: goal,
      title: "Release",
      due: "",
      done: false,
      milestones: [{ id: crypto.randomUUID(), title: "Write", done: true }],
    },
  ];
  const habit = crypto.randomUUID();
  record.habits = [
    { id: habit, title: "Practice", days: [0, 1], target: 1, checks: [day], rest: [], since: day },
  ];
  record.tasks = [{ ...newTask("Portfolio", day), done: true, goals: [goal], habits: [habit] }];
  record.reviews = { "week-2026-05-09": "Progress", "week-2026-05-09-next": "Follow up" };
  record.history = [
    {
      id: crypto.randomUUID(),
      mode: "manual",
      day,
      finished: start + 300 * minute,
      habitIds: [habit],
      intervals: [{ taskId: record.tasks[0]!.id, from: start, to: start + 300 * minute }],
    },
  ];
  const saveAt = (rev: number) => save(owner, rev, crypto.randomUUID(), record);
  async function balance() {
    await db.exec("reset role");
    const res = await db.query(
      "select coalesce(sum(xp_delta),0)::int xp,coalesce(sum(coin_delta),0)::int coins,count(*)::int events from olivepace.reward_events where user_id=$1",
      [owner],
    );
    await db.exec("set role authenticated");
    return res.rows[0];
  }
  await saveAt(0);
  const before = await balance();
  expect(before).toMatchObject({ xp: 520, coins: 10 });
  expect(rewardsFor(record)).toMatchObject({ xp: 520, coins: 10 });
  await saveAt(1);
  expect(await balance()).toEqual(before);
  await expect(save(owner, 2, crypto.randomUUID(), { ...record, inventory: ["gold"] })).rejects.toThrow(
    "coins",
  );
  Object.assign(record, purchase(record, "clay"));
  await saveAt(2);
  expect(await balance()).toMatchObject({ coins: 0 });
  record.history = [];
  await saveAt(3);
  expect(await balance()).toMatchObject({ xp: 220 });
  expect((await read()).record!.inventory).toEqual(["clay"]);
  await expect(db.query("select * from olivepace.reward_events")).rejects.toThrow();
  await db.exec("reset role");
  expect(
    (await db.query("select count(*)::int as count from olivepace.inventory where user_id=$1", [owner]))
      .rows,
  ).toEqual([{ count: 1 }]);
});
it("reads changes by revision, distinguishes an unset field and scopes device alerts", async () => {
  const owner = await newOwner();
  const d = emptyData();
  d.oneOff = { ...d.profile, duration: 15, activity: "Studio" };
  d.reviews = { "week-2026-05-10": "Review", "week-2026-05-10-next": "Practice" };
  d.tasks = [{ ...newTask("Portfolio", "2026-05-10"), category: "Design" }];
  await save(owner, 0, crypto.randomUUID(), d);
  const device = crypto.randomUUID();
  const poll = await db.query<{ value: { record: unknown; revision: number } }>(
    "select olive_read($1,$2,$3,$4) as value",
    [1, owner, device, true],
  );
  expect(poll.rows[0]!.value).toMatchObject({ revision: 1, record: null });
  await expect(db.query("select olive_read($1,$2,$3,$4)", [1, a, device, false])).rejects.toThrow();
  const patch = "select olive_commit($1,$2,$3,$4,$5::text[]) as value";
  const fields = ["oneOff", "daily"];
  const params = [owner, 1, crypto.randomUUID(), JSON.stringify({ daily: 45 }), fields];
  await db.query(patch, params);
  expect((await read()).record).toEqual({ ...d, daily: 45, oneOff: undefined });
  await expect(
    db.query(patch, [owner, 2, crypto.randomUUID(), JSON.stringify({ tasks: [] }), fields]),
  ).rejects.toThrow();
  await db.exec("reset role");
  expect((await db.query("select alerts from olivepace.devices where user_id=$1", [owner])).rows).toEqual([
    { alerts: true },
  ]);
  expect((await db.query("select name from olivepace.categories where user_id=$1", [owner])).rows).toEqual([
    { name: "Design" },
  ]);
  expect(
    (await db.query("select reflection,next_step from olivepace.reviews where user_id=$1", [owner])).rows,
  ).toEqual([{ reflection: "Review", next_step: "Practice" }]);
});

it("round-trips palette, sound and a stable session recipient between device reads", async () => {
  const owner = await newOwner();
  const recipient = crypto.randomUUID();
  const other = crypto.randomUUID();
  const data = { ...emptyData(), alertDevice: recipient, palette: "ocean" as const,
    theme: "system" as const, audio: { ...quiet, focus: "zen" as const } };
  const live = { ...data, ...startFocus(data, null, Date.now()) };
  await save(owner, 0, crypto.randomUUID(), live);
  const snapshot = async (device: string) => (await db.query<{value: {record: typeof live}}>(
    "select olive_read($1,$2,$3,$4) as value", [0, owner, device, true],
  )).rows[0]!.value.record;
  const a = await snapshot(recipient);
  expect(a).toMatchObject({ palette: "ocean", theme: "system", audio: data.audio, notifications: false });
  expect(boundaryKey(a.clock!, recipient)).toBeTruthy();
  await db.query("select olive_commit($1,$2,$3,$4,$5::text[])", [
    owner, 1, crypto.randomUUID(), JSON.stringify({ alertDevice: other }), ["alertDevice"],
  ]);
  const b = await snapshot(other);
  expect(b.alertDevice).toBe(other);
  expect(boundaryKey(b.clock!, other)).toBeNull();
  expect(b.clock).toEqual(a.clock);
});

it("shares the floating display without breaking installed clients or replaying a change", async () => {
  const owner = await newOwner();
  const change = crypto.randomUUID();
  const sql = "select public.olive_commit_v2($1,$2,$3,$4,$5::text[]) as result";
  const get = async (id = owner, since = -1) => (await db.query<{value: {record: unknown}}>(
    "select public.olive_read_v2($1,$2,$3,null) as value", [since, id, crypto.randomUUID()],
  )).rows[0]!.value.record;
  const set = (revision: number, mode: string, op = crypto.randomUUID()) =>
    db.query(sql, [owner, revision, op, { floatingDisplay: mode }, ["floatingDisplay"]]);
  await save(owner, 0, crypto.randomUUID(), emptyData());
  await set(1, "expanded", change);
  expect(await get()).toMatchObject({ floatingDisplay: "expanded" });
  expect(await get(owner, 2)).toBeNull();
  expect((await read()).record).not.toHaveProperty("floatingDisplay");
  await db.query("select public.olive_commit($1,2,$2,$3,$4::text[])", [
    owner, crypto.randomUUID(), { daily: 45 }, ["daily"],
  ]);
  expect(await get()).toMatchObject({ floatingDisplay: "expanded", daily: 45 });
  await set(3, "minimal");
  expect((await set(1, "expanded", change)).rows[0]).toMatchObject({ result: { status: "replay" } });
  expect((await set(2, "compact")).rows[0]).toMatchObject({ result: { status: "conflict" } });
  await expect(set(4, "unrecognized")).rejects.toThrow();
  await expect(db.query(sql, [owner, 4, crypto.randomUUID(), { floatingDisplay: "compact" }, ["daily"]]))
    .rejects.toThrow();
  await expect(get(a)).rejects.toThrow("Account mismatch");
  await expect(db.query(sql, [a, 4, crypto.randomUUID(), {}, []])).rejects.toThrow("Account mismatch");
  expect(await get()).toMatchObject({ floatingDisplay: "minimal", daily: 45 });
  expect((await read()).revision).toBe(4);
  await db.exec("set role anon");
  await expect(get()).rejects.toThrow();
  await expect(set(4, "compact")).rejects.toThrow();
  await db.exec("reset role");
});

it("rehearses rollback of an interrupted upgrade without touching auth identities", async () => {
  const sandbox = new PGlite();
  try {
    await sandbox.exec(`create role authenticated nologin; create role anon nologin;
      create schema auth; create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;`);
    await sandbox.query("insert into auth.users values($1,now())", [a]);
    // Group the same unpublished DDL under the deployment transaction in memory.
    await sandbox.exec("begin");
    for (const sql of migrations)
      await sandbox.exec(sql.replace(/^begin;\s*$/im, "").replace(/commit;\s*$/i, ""));
    expect((await sandbox.query("select user_id from public.profiles")).rows).toEqual([{ user_id: a }]);
    await sandbox.exec("rollback");
    expect(
      (
        await sandbox.query(
          "select to_regclass('public.profiles') as profile,to_regnamespace('olivepace') as private",
        )
      ).rows,
    ).toEqual([{ profile: null, private: null }]);
    expect((await sandbox.query("select id from auth.users")).rows).toEqual([{ id: a }]);
    for (const sql of migrations) await sandbox.exec(sql);
    expect((await sandbox.query("select user_id from public.profiles")).rows).toEqual([{ user_id: a }]);
  } finally {
    await sandbox.close();
  }
}, 30000);

it("preserves offline work, resolves conflicting edits, and accepts later mutations", async () => {
  const owner = await newOwner();
  const base = emptyData();
  const task = newTask("Introduction", "2026-06-02");
  base.tasks = [task];
  await save(owner, 0, crypto.randomUUID(), base);
  let phone: Stored = { owner, revision: 1, base, queue: [] };
  const post = async (cache: Stored) => {
    const p = commitPayload(cache, onlyFirst(cache));
    const result = await db.query<{ receipt: { status: string; revision: number } }>(
      "select olive_commit($1,$2,$3,$4,$5::text[]) receipt",
      [p.p_owner, p.p_revision, p.p_operation, JSON.stringify(p.p_record), p.p_fields],
    );
    return result.rows[0]!.receipt;
  };
  phone = stageChange(phone, { tasks: [{ ...task, title: "Local edit" }] })!;
  await save(owner, 1, crypto.randomUUID(), { ...base, daily: 75 });
  expect((await post(phone)).status).toBe("conflict");
  phone = reconcile(phone, { ...(await read()), serverMs: 0 })!;
  const id = phone.queue[0]!.id;
  expect((await post(phone)).status).toBe("ok");
  const replay = await post(phone);
  expect(replay).toEqual({ status: "replay", revision: 3 });
  phone = acknowledge(phone, id, replay.revision);
  expect((await read()).record).toEqual({ ...phone.base, daily: 75 });
  phone = stageChange(phone, { tasks: [{ ...task, title: "Draft" }] })!;
  const other = { ...phone.base, tasks: [{ ...task, title: "New title" }] };
  await save(owner, 3, crypto.randomUUID(), other);
  expect((await post(phone)).status).toBe("conflict");
  const remote = { ...(await read()), serverMs: 0 };
  expect(reconcile(phone, remote)).toBeNull();
  expect(materialize(resolveConflict(phone, remote, "local")!).tasks[0]!.title).toBe("Draft");
  phone = resolveConflict(phone, remote, "server")!;
  phone = stageChange(phone, { home: "focus" })!;
  expect(await post(phone)).toEqual({ status: "ok", revision: 5 });
  expect((await read()).record).toEqual({ ...other, home: "focus" });
});

it("isolates category IDs, rejects duplicate names atomically and keeps v2 changes compatible", async () => {
  const other = await newOwner();
  const owner = await newOwner();
  const at = +new Date("2026-10-01T12:00");
  const category = createCategory("Study group", at);
  const item = { ...newTask("First", ""), ...assignCategory(category) };
  const data = { ...emptyData(), tasks: [item], categories: [category], insightChart: "donut" as const };
  const op = crypto.randomUUID();
  const sql = "select public.olive_commit_v3($1,$2,$3,$4::jsonb,$5::text[]) as receipt";
  const write = (id: string, rev: number, value: unknown, key = crypto.randomUUID(), fields: string[] | null = null) =>
    db.query<{ receipt: { status: string } }>(sql, [id, rev, key, JSON.stringify(value), fields]);
  const get = async (id: string) => (await db.query<{ doc: typeof data }>(
    "select public.olive_read_v3(null,$1)->'record' as doc", [id])).rows[0]!.doc;
  await expect(get(other)).rejects.toThrow();
  await expect(write(other, 0, data)).rejects.toThrow();
  await expect(db.query("select * from olivepace.task_categories")).rejects.toThrow();
  await expect(write(owner, 0, { ...data, categories: [category, createCategory(" STUDY   group ", at)] })).rejects.toThrow();
  await expect(write(owner, 0, { ...data, categories: [category, {
    ...createCategory("Other", at), name: "\u00a0STUDY\u202fGroup\u3000",
  }] })).rejects.toThrow();
  await expect(write(owner, 0, { ...data, categories: [category, {
    ...createCategory("Other", at), name: "Uncategorized", status: "archived",
  }] })).rejects.toThrow();
  expect((await read()).revision).toBe(0);
  await write(owner, 0, data, op);
  expect((await write(owner, 0, emptyData(), op)).rows[0]!.receipt.status).toBe("replay");
  expect(await get(owner)).toMatchObject(data);
  expect((await read()).record).not.toHaveProperty("categories");
  expect((await read()).record?.tasks[0]).not.toHaveProperty("categoryId");
  await db.query("select public.olive_commit_v2($1,1,$2,$3,$4::text[])", [
    owner, crypto.randomUUID(), JSON.stringify({ tasks: [{ ...newTask("Legacy edit", ""), id: item.id, category: category.name }] }), ["tasks"],
  ]);
  expect(await get(owner)).toMatchObject({ tasks: [{ categoryId: category.id, title: "Legacy edit" }], insightChart: "donut" });
  await expect(write(owner, 2, { categories: [] }, crypto.randomUUID(), ["tasks"])).rejects.toThrow();
  await impersonate(other);
  expect(await get(other)).toBeNull();
  await expect(write(other, 0, { ...data, categories: [] })).rejects.toThrow();
  expect((await read()).revision).toBe(0);
  await db.exec("set role anon");
  await expect(get(owner)).rejects.toThrow();
  await expect(write(owner, 2, data)).rejects.toThrow();
  await db.exec("reset role");
});

it("backfills existing task and historical labels independently and preserves prior credits and revisions", async () => {
  const local = new PGlite();
  try {
    const index = migrationNames.indexOf("20261229203738_managed_categories.sql");
    expect(index).toBeGreaterThan(0);
    await prepareDatabase(local, migrations.slice(0, index));
    const owner = crypto.randomUUID();
    await local.query("insert into auth.users values ($1,now())", [owner]);
    await local.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    const task = { ...newTask("Read", ""), category: " Study  Group " };
    const d = emptyData();
    d.tasks = [task, { ...newTask("Quiz", ""), category: "study\u00a0group" }];
    d.history = [{ id: crypto.randomUUID(), mode: "manual", finished: 61000, day: "1970-01-01",
      intervals: [{ from: 1000, to: 61000, taskId: task.id, category: "Library" }] }];
    Object.assign(d, startFocus(d, task.id, 62000));
    await local.query("select public.olive_commit_v2($1,0,$2,$3::jsonb)", [owner, crypto.randomUUID(), JSON.stringify(d)]);
    const original = async () => (await local.query("select id,payload,revision from olivepace.sessions order by id")).rows;
    const snapshot = await original();
    await local.exec(migrations[index]!);
    expect(await original()).toEqual(snapshot);
    await local.exec("set role authenticated");
    const result = (await local.query<{ value: { revision: number; record: typeof d } }>(
      "select public.olive_read_v3(null,$1) as value", [owner])).rows[0]!.value;
    expect(result.revision).toBe(1);
    const record = result.record;
    expect(record.categories).toHaveLength(2);
    expect(record.tasks[0]!.categoryId).toBe(record.tasks[1]!.categoryId);
    expect(record.clock?.categoryId).toBe(record.tasks[0]!.categoryId);
    expect(record.history[0]!.intervals[0]!.categoryId).toBe(record.categories?.find((c) => c.name === "Library")!.id);
    expect(rewardsFor(record)).toEqual(rewardsFor(d));
    expect(decodeBackup(encodeBackup(record, 64000)).categories).toEqual(record.categories);
    await local.query("select public.olive_delete_account($1,'OlivePace')", [owner]);
    await local.exec("reset role");
    expect((await local.query("select id from olivepace.task_categories")).rows).toEqual([]);
    expect((await local.query("select category_id from olivepace.focus_categories")).rows).toEqual([]);
  } finally {
    await local.close();
  }
}, 30000);
