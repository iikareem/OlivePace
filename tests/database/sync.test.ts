import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { prepareDatabase } from "./fixture";
import { AccountSync, type View } from "../../src/features/sync/controller";
import { emptyData, newTask, habitDone, goalProgress, localDay, type Data } from "../../src/features/workspace/model";
import { defaultLayout } from "../../src/features/workspace/layout";
import { timerCommand, timerView } from "../../src/features/focus/companion-window";
import { finishFocus, startFocus } from "../../src/features/focus/actions";
import { minute, readClock, totalTime } from "../../src/features/focus/clock";
import { quiet } from "../../src/features/focus/sounds";
import { rewardsFor } from "../../src/features/garden/rewards";
import { archiveCategory, assignCategory, createCategory, migrateCategories, moveTasks, saveCategory, toggleDone } from "../../src/features/planning/categories";
import { decodeBackup, encodeBackup } from "../../src/features/data/backup";
import { breakdown } from "../../src/features/reports/breakdown";
import { enqueue, type Stored } from "../../src/features/sync/state";

// Two real controllers and the migrated PostgreSQL database. Only session,
// IndexedDB and network delivery are simulated. This is not a hosted login test.
const { browserClient, loadCache } = vi.hoisted(() => ({ browserClient: vi.fn(), loadCache: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ browserClient }));
vi.mock("@/lib/desktop", () => ({ desktopHost: () => undefined }));
vi.mock("../../src/features/sync/cache", () => ({
  loadCache, saveCache: vi.fn(), rememberAccount: vi.fn(), unbindAccount: vi.fn(),
}));

const db = new PGlite();
const connections = new Set<ReturnType<typeof device>>();
beforeAll(() => prepareDatabase(db), 30000);
afterEach(async () => {
  for (const peer of connections) await peer.sync.stop();
  connections.clear();
  vi.unstubAllGlobals();
});
afterAll(() => db.close());

async function account() {
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval, setTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("navigator", { onLine: true });
  const id = crypto.randomUUID();
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1,now())", [id]);
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  return id;
}

type Message = { new: { user_id: string; revision: number } };
function device(owner: string, cached?: Stored) {
  let status: (value: string) => void;
  let event: (payload: Message) => void;
  let connected = false;
  let view: View;
  let dropResponse = false;
  let ready = true;
  const stream = {
    on(name: string, options: object, receive: typeof event) {
      expect(name).toBe("postgres_changes");
      expect(options).toMatchObject({ event: "UPDATE", table: "profiles", filter: "user_id=eq." + owner });
      event = receive;
      return stream;
    },
    subscribe(callback: typeof status) { status = callback; return stream; },
  };
  loadCache.mockResolvedValueOnce(cached);
  browserClient.mockReturnValueOnce({
    auth: {
      getUser: () => ({ data: { user: { id: owner, email_confirmed_at: "2026-01-01" } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    channel: () => stream,
    removeChannel() { connected = false; },
    async rpc(name: string, args: Record<string, unknown>) {
      if (!ready) return { error: { code: "PGRST202" }, status: 404 };
      const read = name === "olive_read_v4";
      if (!read && name !== "olive_commit_v4") throw new Error("Unexpected endpoint");
      const result = await db.query<{ value: { status?: string; revision: number } }>(
        read ? "select public.olive_read_v4($1,$2,$3,$4) as value"
          : "select public.olive_commit_v4($1,$2,$3,$4,$5::text[]) as value",
        read ? [args.p_since, args.p_owner, args.p_device, args.p_alerts]
          : [args.p_owner, args.p_revision, args.p_operation, JSON.stringify(args.p_record), args.p_fields],
      );
      const data = result.rows[0]!.value;
      if (data.status === "ok") {
        for (const peer of connections) peer.receive({ new: { user_id: owner, revision: data.revision } });
        if (dropResponse) { dropResponse = false; throw new Error("Response lost"); }
      }
      return { data, status: 200 };
    },
  });
  const sync = new AccountSync(owner, (next) => { view = next; });
  return {
    sync,
    setReady(value: boolean) { ready = value; },
    get data() { return view.data!; },
    get view() { return view; },
    receive(message: Message) { if (connected) event(message); },
    loseNextResponse() { dropResponse = true; },
    connect(active = true) {
      connected = active;
      status(active ? "SUBSCRIBED" : "CHANNEL_ERROR");
    },
  };
}

async function peer(owner: string, cached?: Stored) {
  const client = device(owner, cached);
  connections.add(client);
  await client.sync.start(true);
  expect(client.view.status).toBe("synced");
  return client;
}

const reached = (check: () => void) => vi.waitFor(check, { timeout: 3000, interval: 12 });

it("keeps a pending draft while the planning RPC is unavailable and retries after upgrade", async () => {
  const owner = await account();
  const client = await peer(owner);
  client.setReady(false);
  const category = createCategory("Pending", Date.now());
  client.sync.update({ categories: [category] });
  await reached(() => expect(client.view.status).toBe("migration"));
  expect(client.view.pending).toBe(true);
  expect(client.data.categories).toEqual([category]);
  client.setReady(true);
  await client.sync.retry();
  expect(client.view.status).toBe("synced");
  expect((await peer(owner)).data.categories).toEqual([category]);
});

it("hydrates hidden planning fields before sending older cached edits, including a lost v3 receipt", async () => {
  const owner = await account();
  const web = await peer(owner);
  const category = createCategory("Learning", 123);
  const task = { ...newTask("Words", ""), ...assignCategory(category), pinnedOn: "2026-11-12" };
  const habit = { id: crypto.randomUUID(), title: "Study", since: "2026-11-01", days: [1,2,3,4,5],
    target: 15, period: "month" as const, checks: [], rest: [], categoryIds: [category.id] };
  const goal = { id: crypto.randomUUID(), title: "Fluency", done: false, due: "", categoryIds: [category.id], milestones: [] };
  web.sync.update({ categories: [category], tasks: [task], habits: [habit], goals: [goal] });
  await reached(() => expect(web.view.status).toBe("synced"));
  const oldRead = async () => (await db.query<{ doc: Data }>(
    "select public.olive_read_v3(null,$1)->'record' as doc", [owner])).rows[0]!.doc;
  const base = await oldRead();
  expect(base.habits[0]!.target).toBe(5);
  const edits = {
    tasks: [{ ...base.tasks[0]!, title: "Sentences" }],
    habits: [{ ...base.habits[0]!, checks: ["2026-11-02"] }],
    goals: [{ ...base.goals[0]!, due: "2027-03-01" }],
  };
  const queued = enqueue({ owner, base, queue: [], revision: 1, format: 3 }, edits);
  const older = await peer(owner, queued);
  expect(older.data.tasks[0]).toMatchObject({ title: "Sentences", pinnedOn: task.pinnedOn });
  expect(older.data.habits[0]).toEqual({ ...habit, checks: ["2026-11-02"] });
  expect(older.data.goals[0]?.categoryIds).toEqual([category.id]);

  const legacy = await oldRead();
  const attempted = enqueue({ owner, base: legacy, queue: [], revision: 2, format: 3 }, { daily: 90 });
  await db.query("select public.olive_commit_v3($1,2,$2,$3::jsonb,array['daily'])",
    [owner, attempted.queue[0]!.id, JSON.stringify({ daily: 90 })]);
  const device = await peer(owner, enqueue(attempted, { ...edits, daily: 105 }));
  await web.sync.sync();
  expect(web.data.daily).toBe(105);
  expect(web.data.habits).toEqual(older.data.habits);
  expect(web.data.tasks).toEqual(older.data.tasks);
  expect(device.data.goals).toEqual(older.data.goals);

  const backup = decodeBackup(encodeBackup(web.data));
  web.sync.update(emptyData(), true);
  await reached(() => expect(web.view.status).toBe("synced"));
  web.sync.update(backup, true);
  await reached(() => expect(web.view.status).toBe("synced"));
  await device.sync.sync();
  expect(device.data.habits).toEqual(older.data.habits);
  expect(device.data.tasks).toEqual(older.data.tasks);
  expect(device.data.goals).toEqual(older.data.goals);
});

it("catches subscription gaps and synchronizes settings, work and floating preferences both ways", async () => {
  const owner = await account();
  const desktop = await peer(owner);
  const web = await peer(owner);
  desktop.connect();
  const day = "2026-10-01";
  const habit = { id: crypto.randomUUID(), title: "Read", since: day, days: [4], target: 1, checks: [], rest: [] };
  const task = { ...newTask("Read chapter", day), habits: [habit.id] };
  const prefs: Partial<Data> = {
    palette: "ocean", theme: "system", language: "ar-EG", daily: 80, home: "focus",
    audio: { ...quiet, short: "wood", volume: 45 }, floatingDisplay: "expanded", shortcuts: true,
    alertDevice: desktop.view.device, notifications: true,
    goals: [{ id: crypto.randomUUID(), title: "Study", due: day, done: false,
      milestones: [{ id: crypto.randomUUID(), title: "Draft", done: false }] }],
    habits: [habit], tasks: [task], inbox: [{ id: crypto.randomUUID(), title: "Outline" }],
    layouts: { desktop: [...defaultLayout].reverse(), phone: defaultLayout },
    blocks: [{ id: crypto.randomUUID(), title: "Read", from: 1000, to: 10000, taskId: task.id }],
    reviews: { "week-2026-10-01": "Read daily" }, companion: "Olive",
  };
  desktop.sync.update(prefs);
  await reached(() => expect(desktop.view.status).toBe("synced"));
  expect(desktop.data.tasks).toHaveLength(1);
  expect(web.data.tasks).toHaveLength(0);
  web.connect();
  await reached(() => expect(web.data).toMatchObject({ ...prefs, notifications: false }));
  expect(web.view.device).not.toEqual(desktop.view.device);
  const old = await peer(owner, { owner, base: emptyData(), revision: 1, queue: [] });
  expect(old.data.floatingDisplay).toBe("expanded");
  web.sync.update({ theme: "dark", floatingDisplay: "minimal", alertDevice: web.view.device });
  await reached(() => expect(desktop.data).toMatchObject({
    theme: "dark", floatingDisplay: "minimal", notifications: true, alertDevice: web.view.device,
  }));
  desktop.connect(false);
  web.sync.update({ palette: "sakura" });
  await reached(() => expect(web.view.status).toBe("synced"));
  expect(desktop.data.palette).toBe("ocean");
  desktop.connect();
  await reached(() => expect(desktop.data.palette).toBe("sakura"));
  expect(desktop.view.pending).toBe(false);
});

it("rebases an offline desktop change over web edits and flags a true conflict", async () => {
  const owner = await account();
  const web = await peer(owner);
  const desktop = await peer(owner);
  vi.stubGlobal("navigator", { onLine: false });
  desktop.sync.update({ theme: "dark", audio: { ...quiet, focus: "zen" } });
  expect(desktop.view.status).toBe("offline");
  vi.stubGlobal("navigator", { onLine: true });
  web.sync.update({ palette: "mint", audio: { ...quiet, short: "wood" } });
  await reached(() => expect(web.view.status).toBe("synced"));
  await desktop.sync.retry();
  expect(desktop.view.status).toBe("synced");
  await web.sync.sync();
  expect(web.data).toMatchObject({ palette: "mint", theme: "dark", audio: { focus: "zen", short: "wood" } });
  expect(web.data).toEqual(desktop.data);
  web.sync.update({ daily: 30 });
  await reached(() => expect(web.view.status).toBe("synced"));
  desktop.sync.update({ daily: 60 });
  await reached(() => expect(desktop.view.status).toBe("conflict"));
  expect(desktop.data.daily).toBe(60);
  expect(desktop.view.remote?.record?.daily).toBe(30);
  desktop.sync.resolve("server");
  await reached(() => expect(desktop.view.status).toBe("synced"));
  expect(desktop.data.daily).toBe(30);
});

it.each(["flowtime", "stopwatch"] as const)("keeps %s running while another device edits settings", async (mode) => {
  const owner = await account();
  const web = await peer(owner);
  const desktop = await peer(owner);
  web.connect();
  desktop.connect();
  const t = Date.UTC(2026, 9, 8, 9);
  const profile = { ...desktop.data.profile, mode, style: "digital" as const };
  desktop.sync.update({ profile, ...startFocus({ ...desktop.data, profile }, null, t) });
  await reached(() => expect(web.data.clock?.mode).toBe(mode));
  const active = web.data.clock;
  web.sync.update({ palette: "lavender", floatingDisplay: "compact", daily: 100 });
  await reached(() => expect(desktop.data.floatingDisplay).toBe("compact"));
  expect(desktop.data.clock).toEqual(active);
  expect(desktop.data.profile).toEqual(profile);
  web.sync.update(finishFocus(web.data, t + 10 * minute));
  await reached(() => expect(desktop.data.history).toHaveLength(1));
  expect(totalTime(desktop.data.history[0]!.intervals)).toBe(10 * minute);
  expect(desktop.data.clock).toBeNull();
  expect(desktop.data.suggestion).toBe(mode === "flowtime" ? 2 : 0);
});

it("replays a lost finish and synchronizes pauses, a break and rewards without double credit", async () => {
  const owner = await account();
  const web = await peer(owner);
  const desktop = await peer(owner);
  web.connect();
  desktop.connect();
  const t = Date.UTC(2026, 9, 12, 10);
  const appearance = { palette: "mint", theme: "dark", locale: "en" } as const;
  web.sync.update(startFocus(web.data, null, t));
  await reached(() => expect(desktop.data.clock?.since).toBe(t));
  const id = desktop.data.clock!.id;
  const snapshot = timerView(desktop.data, t + minute, appearance);
  desktop.sync.update(timerCommand(desktop.data, snapshot.revision, "pause", t + minute)!);
  await reached(() => expect(web.data.clock?.since).toBeNull());
  expect(timerCommand(web.data, snapshot.revision, "pause", t + 2 * minute)).toBeUndefined();
  const paused = timerView(web.data, t + 3 * minute, appearance);
  web.sync.update(timerCommand(web.data, paused.revision, "resume", t + 3 * minute)!);
  await reached(() => expect(desktop.data.clock?.since).toBe(t + 3 * minute));
  desktop.connect(false);
  desktop.loseNextResponse();
  desktop.sync.update(finishFocus(desktop.data, t + 27 * minute, true));
  await reached(() => expect(desktop.view.status).toBe("error"));
  await reached(() => expect(web.data.clock?.phase).toBe("break"));
  await desktop.sync.retry();
  expect(desktop.view.pending).toBe(false);
  expect(web.data.history).toHaveLength(1);
  expect(web.data.history[0]!.id).toBe(id);
  expect(totalTime(web.data.history[0]!.intervals)).toBe(25 * minute);
  expect(web.data.history).toEqual(desktop.data.history);
  expect(rewardsFor(web.data)).toEqual(rewardsFor(desktop.data));
  expect(web.data.clock).toEqual(desktop.data.clock);
  expect(web.data.rounds).toBe(1);
});

it("syncs a category move during focus and reconnects an offline rename without moving its history", async () => {
  const owner = await account();
  const web = await peer(owner);
  const desktop = await peer(owner);
  const now = +new Date("2026-10-01T10:00");
  const a = createCategory("Learning", now);
  const b = createCategory("Work", now, 1);
  const task = { ...newTask("Read", "2026-10-01"), ...assignCategory(a) };
  web.sync.update({ tasks: [task], categories: [a, b], insightChart: "table", planView: "categories",
    profile: { ...web.data.profile, mode: "stopwatch" } });
  await reached(() => expect(web.view.status).toBe("synced"));
  await desktop.sync.sync();
  expect(desktop.data).toMatchObject({ categories: [a, b], insightChart: "table", planView: "categories" });
  desktop.sync.update(startFocus(desktop.data, task.id, now));
  await reached(() => expect(desktop.view.status).toBe("synced"));
  await web.sync.sync();
  web.sync.update(moveTasks(web.data, [task.id], b.id, now + 60 * minute));
  await reached(() => expect(web.view.status).toBe("synced"));
  await desktop.sync.sync();
  expect(desktop.data.clock?.intervals[0]?.categoryId).toBe(a.id);
  expect(desktop.data.clock?.categoryId).toBe(b.id);
  desktop.sync.update(finishFocus(desktop.data, now + 90 * minute));
  await reached(() => expect(desktop.view.status).toBe("synced"));
  await web.sync.sync();
  vi.stubGlobal("navigator", { onLine: false });
  web.sync.update(saveCategory(web.data, { ...a, name: "Personal development" }, now + 91 * minute)!);
  expect(web.view.status).toBe("offline");
  vi.stubGlobal("navigator", { onLine: true });
  desktop.sync.update({ insightGroup: "categories" });
  await reached(() => expect(desktop.view.status).toBe("synced"));
  await web.sync.retry();
  await desktop.sync.sync();
  expect(desktop.data.history[0]?.intervals.map((s) => s.categoryId)).toEqual([a.id, b.id]);
  expect(desktop.data.categories?.[0]?.name).toBe("Personal development");
  expect(web.data.insightGroup).toBe("categories");
  desktop.sync.update(archiveCategory(desktop.data, b.id, true, now + 92 * minute));
  await reached(() => expect(desktop.view.status).toBe("synced"));
  await web.sync.sync();
  expect(web.data.tasks[0]).toMatchObject({ archivedBy: b.id, archived: true });
  desktop.sync.update(saveCategory(desktop.data, { ...desktop.data.categories![0]!, name: "Math" }, now + 93 * minute)!);
  await reached(() => expect(desktop.view.status).toBe("synced"));
  web.sync.update(saveCategory(web.data, { ...web.data.categories![0]!, name: "Science" }, now + 93 * minute)!);
  await reached(() => expect(web.view.status).toBe("conflict"));
  expect(web.data.categories?.[0]?.name).toBe("Science");
  expect(web.view.remote?.record?.categories?.[0]?.name).toBe("Math");
});

it("maps an offline v2 cache onto the server backfill before replaying edits", async () => {
  const owner = await account();
  const at = +new Date("2026-11-10T10:00");
  const task = { ...newTask("Original", ""), category: "Work" };
  const old: Data = {
    ...emptyData(), tasks: [task], history: [{
      id: crypto.randomUUID(), mode: "manual", day: "2026-11-10", finished: at,
      intervals: [{ from: at-minute, to: at, taskId: task.id, category: "Work" }],
    }],
  };
  const seed = migrateCategories(old, at);
  const existing = seed.categories![0]!;
  const empty = createCategory("Empty on web", at);
  seed.categories = [{ ...existing, description: "Keep this", icon: "star" }, empty];
  const web = await peer(owner);
  web.sync.update(seed);
  await reached(() => expect(web.view.status).toBe("synced"));
  const local = migrateCategories(old, at + 100);
  const provisional = local.categories![0]!;
  expect(provisional.id).not.toBe(existing.id);
  const queue = enqueue({ owner, format: 2, revision: 1, base: old, queue: [] }, {
    categories: local.categories, tasks: local.tasks, history: local.history,
  });
  const renamed = saveCategory(local, { ...provisional, name: "Client work" }, at+200)!;
  const desktop = await peer(owner, enqueue(queue, renamed));
  await web.sync.sync();
  for (const d of [desktop.data, web.data]) {
    expect(d.categories).toHaveLength(2);
    expect(d.categories).toContainEqual(empty);
    expect(d.categories).toContainEqual(expect.objectContaining({
      id: existing.id, name: "Client work", description: "Keep this", icon: "star", createdAt: at,
    }));
    expect(d.tasks[0]).toMatchObject({ category: "Client work", categoryId: existing.id });
    expect(d.history[0]!.intervals[0]!.categoryId).toBe(existing.id);
  }
});

it("rehearses the portfolio journey and full category backup across two local clients", async () => {
  const owner = await account();
  const laptop = await peer(owner);
  const phone = await peer(owner);
  laptop.connect();
  phone.connect();
  const start = +new Date("2026-10-05T10:00");
  const day = localDay(start);
  const work = createCategory("Personal Development", start);
  const other = createCategory("Ideas", start);
  const goal = { id: crypto.randomUUID(), title: "Publish a portfolio", milestones: [], due: "", done: false };
  const habit = { id: crypto.randomUUID(), title: "Work on it", days: [1,3,5], target: 3, since: day, checks: [], rest: [] };
  const task = { ...newTask("Write the project introduction", day), habits: [habit.id], goals: [goal.id],
    minutes: 25, ...assignCategory(work) };
  laptop.sync.update({ categories: [work, other], tasks: [task], goals: [goal], habits: [habit] });
  await reached(() => expect(phone.data.tasks[0]?.id).toBe(task.id));
  const appearance = { palette: "classic", theme: "light", locale: "en" } as const;
  laptop.sync.update(startFocus(laptop.data, task.id, start));
  await reached(() => expect(phone.data.clock?.taskId).toBe(task.id));
  const pause = start + 10 * minute;
  phone.sync.update(timerCommand(phone.data, timerView(phone.data, pause, appearance).revision, "pause", pause)!);
  await reached(() => expect(laptop.data.clock?.since).toBeNull());
  const resume = pause + 5 * minute;
  for (const app of [laptop, phone]) expect(readClock(app.data.clock!, resume).remaining).toBe(15 * minute);
  laptop.sync.update(timerCommand(laptop.data, timerView(laptop.data, resume, appearance).revision, "resume", resume)!);
  await reached(() => expect(phone.data.clock?.since).toBe(resume));
  phone.sync.update(finishFocus(phone.data, resume + 15 * minute));
  await reached(() => expect(laptop.data.history).toHaveLength(1));
  const session = laptop.data.history[0]!;
  const note = "Add the comparison image";
  laptop.sync.update({ history: [{ ...session, note }] });
  await reached(() => expect(phone.data.history[0]?.note).toBe(note));
  for (const app of [laptop, phone]) {
    expect(habitDone(app.data, habit, day)).toBe(true);
    expect(goalProgress(app.data, goal)).toBe(0);
    expect(app.data.tasks[0]?.done).toBe(false);
    expect(breakdown(app.data, day, "2026-10-06", "categories", {}).rows[0])
      .toMatchObject({ id: work.id, ms: 25 * minute, average: 25 * minute, sessions: 1, completed: 0 });
  }
  phone.sync.update(toggleDone(phone.data, task.id, day));
  await reached(() => expect(goalProgress(laptop.data, goal)).toBe(1));
  const saved = encodeBackup(laptop.data);
  const rewards = rewardsFor(laptop.data);
  laptop.sync.update(moveTasks(laptop.data, [task.id], other.id, resume + 20 * minute));
  await reached(() => expect(phone.data.tasks[0]?.categoryId).toBe(other.id));
  phone.sync.update(decodeBackup(saved), true);
  await reached(() => expect(laptop.data.tasks[0]?.categoryId).toBe(work.id));
  expect(laptop.data.categories).toEqual([work, other]);
  expect(laptop.data.history).toEqual([{ ...session, note }]);
  expect(rewardsFor(laptop.data)).toEqual(rewards);
  expect(laptop.data.tasks[0]?.completedCategoryId).toBe(work.id);
});
