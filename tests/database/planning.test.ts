import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { migrationNames, migrations, prepareDatabase } from "./fixture";
import { dataSchema } from "../../src/features/data/schema";
import { assignCategory, createCategory } from "../../src/features/planning/categories";
import { rewardsFor } from "../../src/features/garden/rewards";
import { emptyData, newTask, type Data } from "../../src/features/workspace/model";

const db = new PGlite();
const owner = crypto.randomUUID();
const other = crypto.randomUUID();
const legacyOwner = crypto.randomUUID();
const day = "2027-02-22";
const category = createCategory("Study", 1000);
const second = createCategory("Work", 2000);
const goal = { id: crypto.randomUUID(), title: "Read", milestones: [], due: "", done: false, categoryIds: [category.id] };
const habit = {
  id: crypto.randomUUID(), title: "Reading", since: "2027-02-01", days: [1],
  period: "month" as const, target: 5, categoryIds: [second.id, category.id],
  checks: ["2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"], rest: [],
};
const task = { ...newTask("Chapter", ""), ...assignCategory(category), pinnedOn: day };
const document: Data = { ...emptyData(), categories: [category, second], tasks: [task], habits: [habit], goals: [goal] };

beforeAll(async () => {
  const index = migrationNames.indexOf("20261231083400_planning_editors.sql");
  expect(index).toBeGreaterThan(0);
  await prepareDatabase(db, []);
  // The hosted project owns the app schema without PostgreSQL superuser privileges.
  // Exercise the actual upgrade under the same restriction, including existing records.
  await db.exec(`
    create role planning_owner nologin nosuperuser;
    do $$ begin
      execute format('grant create on database %I to planning_owner', current_database());
    end $$;
    grant create on schema public to planning_owner;
    grant usage on schema auth to planning_owner;
    grant select, insert, delete, references, trigger on auth.users to planning_owner;
    alter publication supabase_realtime owner to planning_owner;
    set role planning_owner;
  `);
  for (const script of migrations.slice(0, index)) await db.exec(script);
  await db.query("insert into auth.users values ($1,now())", [legacyOwner]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [legacyOwner]);
  const weekly = { id: crypto.randomUUID(), title: "Weekly", days: [3], checks: ["2027-02-03"], rest: [],
    since: "2027-02-03", target: 1 };
  await write(0, { ...emptyData(), weekLocale: "ar-EG", habits: [weekly] }, null, crypto.randomUUID(), 3, legacyOwner);
  for (const script of migrations.slice(index)) await db.exec(script);
  await db.query("insert into auth.users values ($1,now()),($2,now())", [owner, other]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  await db.exec("set role authenticated");
}, 30000);
afterAll(() => db.close());

async function write(revision: number, doc: Partial<Data>, fields: string[] | null = null,
  operation = crypto.randomUUID(), version = 4, actor = owner) {
  const response = await db.query<{ value: { revision: number; status: string } }>(
    `select public.olive_commit${version === 1 ? "" : "_v" + version}($1,$2,$3,$4::jsonb,$5::text[]) as value`,
    [actor, revision, operation, JSON.stringify(doc), fields]);
  return response.rows[0]!.value;
}
async function read(version = 4, actor = owner) {
  const result = await db.query<{ doc: Data }>(
    `select public.olive_read${version === 1 ? "" : "_v" + version}(null,$1)->'record' as doc`, [actor]);
  return result.rows[0]!.doc;
}
async function checkCredits() {
  const record = dataSchema.parse(await read());
  await db.exec("reset role");
  const { rows } = await db.query<{ xp: number; events: number }>(
    "select coalesce(sum(xp_delta),0)::int xp,count(*)::int events from olivepace.reward_events where user_id=$1", [owner]);
  await db.exec("set role authenticated");
  expect(rows[0]!.xp).toBe(rewardsFor(record).xp);
  return rows[0]!;
}

async function withLegacyAccount(run: (id: string) => Promise<void>) {
  const id = crypto.randomUUID();
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1,now())", [id]);
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  try {
    await write(0, { ...document, habits: [{ ...habit, checks: [] }] }, null, crypto.randomUUID(), 4, id);
    await run(id);
  } finally {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  }
}

it.each([1,2,3])("credits fresh v%i category sessions once and preserves historical credit and restores", version =>
  withLegacyAccount(async id => {
    const span = { from: 1000, to: 61000, taskId: task.id, category: category.name,
      ...(version === 3 ? { categoryId: category.id } : {}) };
    const session = { id: crypto.randomUUID(), day, mode: "stopwatch" as const, finished: 61000,
      intervals: [span], habitIds: [] };
    const archived = { ...habit, id: crypto.randomUUID(), archived: true, checks: [] };
    const before = { ...session, id: crypto.randomUUID(), finished: 62000,
      intervals: [{ ...span, from: 61000, to: 62000 }] };
    await write(1, { ...document, habits: [{ ...habit, checks: [] }, archived], history: [before] },
      null, crypto.randomUUID(), 4, id);
    const key = crypto.randomUUID();
    const patch = { history: [before, session] };
    expect((await write(2, patch, ["history"], key, version, id)).status).toBe("ok");
    expect((await write(2, patch, ["history"], key, version, id)).status).toBe("replay");
    const saved = await read(4, id);
    expect(saved.history.map(e => e.habitIds)).toEqual([[], [habit.id]]);
    expect(rewardsFor(saved).xp).toBe(11);
    await write(3, { history: [before, { ...session, note: "Note only" }] }, ["history"],
      crypto.randomUUID(), version, id);
    expect((await read(4, id)).history.map(e => e.habitIds)).toEqual([[], [habit.id]]);
    await db.exec("reset role");
    expect((await db.query("select habit_id from olivepace.habit_sources where user_id=$1", [id])).rows)
      .toEqual([{ habit_id: habit.id }]);
    const balance = await db.query("select sum(xp_delta)::int xp from olivepace.reward_events where user_id=$1", [id]);
    expect(balance.rows).toEqual([{ xp: 11 }]);
    await db.exec("set role authenticated");
    // A manual reassignment is different from an unrelated note edit.
    const away = { ...session, intervals: [{ ...span, taskId: null, category: "", categoryId: undefined }] };
    await write(4, { history: [before, away] }, ["history"], crypto.randomUUID(), version, id);
    expect((await read(4, id)).history[1]?.habitIds).toEqual([]);
    await write(5, patch, ["history"], crypto.randomUUID(), version, id);
    expect((await read(4, id)).history[1]?.habitIds).toEqual([habit.id]);
    await db.query("select public.olive_delete_account($1,'OlivePace')", [id]);
    await db.exec("reset role");
    for (const table of ["habit_categories", "goal_categories"]) {
      expect((await db.query("select user_id from olivepace." + table + " where user_id=$1", [id])).rows).toEqual([]);
    }
  }));

it.each([3,4])("does not match an unlinked v%i interval by its old category label", version =>
  withLegacyAccount(async id => {
    // A historical label can match a newly created category with an unrelated ID.
    // Re-entering the public v1 or v2 adapter would incorrectly award habit credit.
    const session = { id: crypto.randomUUID(), day, mode: "stopwatch" as const, finished: 61000,
      intervals: [{ from: 1000, to: 61000, taskId: null, category: category.name }], habitIds: [] };
    const patch = { history: [session], floatingDisplay: "expanded" as const };
    expect((await write(1, patch, Object.keys(patch), crypto.randomUUID(), version, id)).status).toBe("ok");
    expect(await read(4, id)).toMatchObject({ history: [{ habitIds: [] }], floatingDisplay: "expanded" });
  }));

it.each([1,2,3])("rejects a v%i change to a projected schedule without losing standard edits", version =>
  withLegacyAccount(async id => {
    const projection = (await read(version, id)).habits[0]!;
    const changed = { habits: [{ ...projection, days: [2] }] };
    const key = crypto.randomUUID();
    await expect(write(1, changed, ["habits"], key, version, id)).rejects.toThrow(/schedule/i);
    const ordinary = { habits: [{ ...projection, title: "Keep", checks: [day] }] };
    expect((await write(1, ordinary, ["habits"], key, version, id)).status).toBe("ok");
    expect((await write(1, changed, ["habits"], key, version, id)).status).toBe("replay");
    expect((await write(1, changed, ["habits"], crypto.randomUUID(), version, id)).status).toBe("conflict");
    expect((await read(4, id)).habits[0]).toMatchObject({ title: "Keep", checks: [day], target: 5, days: [1] });
  }));

it("keeps pre-migration weekly rewards in place when an account upgrades midweek", async () => {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [legacyOwner]);
  try {
    const old = await read(4, legacyOwner);
    expect(rewardsFor(old).xp).toBe(40);
    const changed = { ...old.habits[0]!, period: "month" as const, target: 4,
      previous: [{ days: [3], target: 1, until: "2027-02-05" }] };
    await write(1, { habits: [changed] }, ["habits"], crypto.randomUUID(), 4, legacyOwner);
    await db.exec("reset role");
    const events = await db.query(
      "select revision::int, xp_delta::int from olivepace.reward_events where user_id=$1 and rule_key='weeklyHabit'",
      [legacyOwner]);
    expect(events.rows).toEqual([{ revision: 1, xp_delta: 30 }]);
  } finally {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  }
});

it("keeps mixed-version edits, category ownership, retries and period credits atomic", async () => {
  await db.exec("set role anon");
  await expect(read()).rejects.toThrow();
  await expect(write(0, document)).rejects.toThrow();
  await db.exec("set role authenticated");
  await expect(read(4, other)).rejects.toThrow("Account mismatch");
  await expect(write(0, document, null, crypto.randomUUID(), 4, other)).rejects.toThrow("Account mismatch");
  const key = crypto.randomUUID();
  expect(await write(0, document, null, key)).toEqual({ status: "ok", revision: 1 });
  const current = await read();
  expect(current).toMatchObject({ tasks: [task], habits: [habit], goals: [goal] });
  const balance = await checkCredits();
  expect(balance.xp).toBe(70); // Four Mondays in February meet a five-Monday target.
  expect((await write(0, emptyData(), null, key)).status).toBe("replay");
  expect((await write(0, emptyData())).status).toBe("conflict");
  expect(await checkCredits()).toEqual(balance);

  const legacy = await read(3);
  expect(legacy.tasks[0]).not.toHaveProperty("pinnedOn");
  expect(legacy.goals[0]).not.toHaveProperty("categoryIds");
  expect(legacy.habits[0]).toMatchObject({ target: 1, days: [1] });
  for (const field of ["period", "previous", "every", "categoryIds"]) {
    expect(legacy.habits[0]).not.toHaveProperty(field);
  }
  legacy.tasks[0]!.title = "Changed in v3";
  legacy.habits[0]!.title = "More reading";
  expect((await write(1, legacy, null, crypto.randomUUID(), 3)).status).toBe("ok");
  expect(await read()).toMatchObject({
    tasks: [{ title: "Changed in v3", pinnedOn: day }], goals: [goal], habits: [{ ...habit, title: "More reading" }],
  });
  expect(await checkCredits()).toEqual(balance);

  // A completed task keeps its completion category after moving to another one.
  const completed = { ...task, done: true, completed: day, completedCategoryId: category.id, ...assignCategory(second) };
  await write(2, { tasks: [completed] }, ["tasks"]);
  expect((await checkCredits()).xp).toBe(180);
  const future = { ...task, id: crypto.randomUUID(), title: "Next chapter" };
  await write(3, { tasks: [completed, future] }, ["tasks"]);
  expect((await checkCredits()).xp).toBe(80);
  const moved = { ...future, ...assignCategory(second) };
  await write(4, { tasks: [completed, moved] }, ["tasks"]);
  expect((await checkCredits()).xp).toBe(180);

  const updated = { ...habit, period: "custom" as const, target: 2, every: 10, days: [0,1,2,3,4,5,6],
    previous: [{ period: "month" as const, target: 5, days: [1], until: "2027-03-01" }],
    checks: [...habit.checks, "2027-03-03", "2027-03-10", "2027-03-11"] };
  await write(5, { habits: [updated] }, ["habits"]);
  expect((await read()).habits).toEqual([updated]);
  expect((await checkCredits()).xp).toBe(240);
  const checkpoint = { ...goal, milestones: [{ id: crypto.randomUUID(), title: "Part one", done: false }] };
  await write(6, { goals: [checkpoint] }, ["goals"]);
  const last = await checkCredits();
  expect(last.xp).toBe(140);
  for (const invalid of [
    { target: 11 }, { every: 0 }, { every: 3651 }, { period: "year" }, { days: [1, 1] },
    { previous: [...updated.previous, ...updated.previous] },
    { categoryIds: [category.id, category.id] }, { categoryIds: [crypto.randomUUID()] },
  ]) {
    await expect(write(7, { habits: [{ ...updated, ...invalid }] } as Partial<Data>, ["habits"])).rejects.toThrow();
  }
  await expect(write(7, { tasks: [{ ...task, pinnedOn: "2027-02-29" }] }, ["tasks"])).rejects.toThrow();
  expect(await checkCredits()).toEqual(last);
  expect((await read()).habits).toEqual([updated]);

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
  await expect(write(0, { ...emptyData(), goals: [goal] }, null, crypto.randomUUID(), 4, other)).rejects.toThrow();
  await expect(write(0, { ...emptyData(), habits: [habit] }, null, crypto.randomUUID(), 4, other)).rejects.toThrow();
  expect(await read(4, other)).toBeNull();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  expect((await write(7, { ...legacy, categories: legacy.categories })).revision).toBe(8);
  expect((await read()).habits).toEqual(legacy.habits);
  expect((await read()).tasks[0]).not.toHaveProperty("pinnedOn");
  expect((await read()).goals[0]).not.toHaveProperty("categoryIds");
  await checkCredits();
});
