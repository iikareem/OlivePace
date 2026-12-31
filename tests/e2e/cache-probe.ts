// Bundled in memory only by the local Selenium suite. No account or network client.
import { decodeBackup, encodeBackup } from "../../src/features/data/backup";
import { assignCategory, createCategory, moveTasks } from "../../src/features/planning/categories";
import {
  cachedAccount,
  forgetAccount,
  loadCache,
  rememberAccount,
  saveCache,
} from "../../src/features/sync/cache";
import { cacheFormat, materialize, reconcile, stageChange, type Stored } from "../../src/features/sync/state";
import { emptyData, newTask } from "../../src/features/workspace/model";

const key = "olivepace-test-queue";
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}
export async function seed() {
  check(
    location.hostname === "127.0.0.1" && !navigator.onLine && !(await cachedAccount()),
    "fresh offline profile",
  );
  const owner = crypto.randomUUID();
  const second = crypto.randomUUID();
  const task = newTask("Synthetic offline task", "");
  const category = createCategory("Synthetic category", Date.now());
  const root: Stored = {
    owner,
    base: { ...emptyData(), tasks: [task], categories: [] },
    revision: 4,
    format: cacheFormat,
    queue: [],
  };
  const day = "2026-12-31";
  const queued = stageChange(root, {
    categories: [category], insightChart: "donut",
    tasks: [{ ...task, pinnedOn: day }],
    habits: [{ id: crypto.randomUUID(), title: "Offline reading", since: day, days: [1,2,3,4,5],
      target: 10, period: "month", checks: [], rest: [], categoryIds: [category.id] }],
    goals: [{ id: crypto.randomUUID(), title: "Finish", milestones: [], due: "", done: false,
      categoryIds: [category.id] }],
  });
  check(queued, "create category");
  const local = materialize(queued);
  const moved = stageChange(queued, moveTasks(local, [task.id], category.id, Date.now()));
  check(moved, "queued move");
  await saveCache(moved);
  await rememberAccount(owner);
  await saveCache({ ...root, owner: second, base: { ...emptyData(), daily: 30 } });
  sessionStorage.setItem(key, JSON.stringify({ owner, second, id: category.id, op: moved.queue[1]!.id }));
  check(
    await saveCache(root).then(
      () => false,
      () => true,
    ),
    "stale tab overwrote pending edits",
  );
}

export async function recover() {
  check(location.hostname === "127.0.0.1" && !navigator.onLine, "offline read");
  const { owner, second, id, op }: Record<"owner" | "second" | "id" | "op", string> = JSON.parse(sessionStorage.getItem(key)!);
  check((await cachedAccount()) === owner, "account marker");
  const saved = await loadCache(owner);
  check(saved && saved.owner === owner && saved.queue.length === 2 && saved.queue[1]?.id === op, "lost queue");
  const d = materialize(saved);
  check(d.tasks[0]?.categoryId === id && d.insightChart === "donut", "lost category or preferences");
  check(d.tasks[0]?.pinnedOn === "2026-12-31" && d.habits[0]?.target === 10 &&
    d.habits[0]?.period === "month" && d.habits[0]?.categoryIds?.[0] === id &&
    d.goals[0]?.categoryIds?.[0] === id, "lost offline planning data");
  const other = await loadCache(second);
  check(
    other && !materialize(other).tasks.length && !materialize(other).categories?.length,
    "cross-account data",
  );
  const merged = reconcile(saved, {
    owner,
    revision: 5,
    serverMs: Date.now(),
    record: { ...saved.base, daily: 60 },
  });
  check(merged && materialize(merged).daily === 60, "merge");
  const restored = decodeBackup(encodeBackup(materialize(merged)));
  check(
    restored.categories?.[0] && restored.categories[0].id === id &&
      restored.habits[0]?.period === "month" && restored.goals[0]?.categoryIds?.[0] === id &&
      restored.tasks[0]?.pinnedOn === "2026-12-31" &&
      restored.tasks[0]?.category === assignCategory(restored.categories[0]).category,
    "backup",
  );
  await forgetAccount(owner);
  check(
    !(await loadCache(owner)) && !(await cachedAccount()) && !!(await loadCache(second)),
    "scoped sign-out",
  );
  await forgetAccount(second);
  sessionStorage.removeItem(key);
}
