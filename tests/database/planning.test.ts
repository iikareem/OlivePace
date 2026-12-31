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
  await prepareDatabase(db, migrations.slice(0, index));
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
    `select public.olive_commit_v${version}($1,$2,$3,$4::jsonb,$5::text[]) as value`,
    [actor, revision, operation, JSON.stringify(doc), fields]);
  return response.rows[0]!.value;
}
async function read(version = 4, actor = owner) {
  const result = await db.query<{ doc: Data }>(
    `select public.olive_read_v${version}(null,$1)->'record' as doc`, [actor]);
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
