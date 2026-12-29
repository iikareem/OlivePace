import { expect, it } from "vitest";
import { decodeBackup, encodeBackup, historyCsv } from "../data/backup";
import { dataSchema } from "../data/schema";
import { finishFocus, startFocus } from "../focus/actions";
import { minute, pauseClock, resumeClock, totalTime } from "../focus/clock";
import { emptyData, newTask, type Data } from "../workspace/model";
import { sampleData } from "../workspace/sample";
import { recurring } from "./planning";
import {
  archiveCategory,
  assignCategory,
  categoryName,
  createCategory,
  duplicateTask,
  migrateCategories,
  moveCategory,
  moveTasks,
  removeCategory,
  reorderTasks,
  saveCategory,
  taskState,
  toggleDone,
  undoPlan,
  resolveTaskCategory,
} from "./categories";

const now = +new Date("2026-10-01T10:00");
const at = (n: number) => now + n * minute;
it("uses existing names during inline creation and undoes a move at the current time", () => {
  const { data, a, b, first } = setup();
  expect(resolveTaskCategory(data, " WORK ", now)?.category?.id).toBe(b.id);
  expect(resolveTaskCategory(data, "Coffee", now)?.patch.categories).toHaveLength(3);
  Object.assign(data, startFocus(data, first.id, now));
  const previous = { ...data };
  Object.assign(data, removeCategory(data, a.id, b.id, at(3)));
  Object.assign(data, undoPlan(data, previous, at(5)));
  expect(data.tasks).toEqual(previous.tasks);
  expect(data.clock?.intervals.map((s) => s.categoryId)).toEqual([a.id, b.id]);
  expect(data.clock?.since).toBe(at(5));
  expect(data.clock?.categoryId).toBe(a.id);
});
function setup() {
  const a = createCategory("Personal Development", now);
  const b = createCategory("Work", now, 1);
  const first = { ...newTask("Read", "2026-10-01"), queued: true, ...assignCategory(a) };
  const second = { ...newTask("Practice", first.date), parent: first.id, ...assignCategory(a) };
  const data: Data = {
    ...emptyData(),
    tasks: [first, newTask("Later", ""), second],
    categories: [a, b],
    blocks: [{ id: crypto.randomUUID(), title: "Read", from: now, to: at(60), taskId: first.id }],
  };
  return { data, a, b, first, second };
}
it("persists an empty category, normalizes duplicates, edits metadata and preserves custom order", () => {
  const { data, a, b } = setup();
  const extra = createCategory("  New    category  ", at(1));
  Object.assign(data, saveCategory(data, extra, at(1)));
  expect(data.categories?.[2]?.name).toBe("New category");
  expect(saveCategory(data, { ...extra, name: " wOrK " }, at(2))).toBeNull();
  expect(saveCategory(data, createCategory("PERSONAL\t development", now), now)).toBeNull();
  expect(saveCategory(data, createCategory("Uncategorized", now), now)).toBeNull();
  Object.assign(
    data,
    saveCategory(
      data,
      { ...a, name: "Learning", icon: "book", color: "#4059bf", description: "Notes" },
      at(2),
    ),
  );
  Object.assign(data, moveCategory(data, extra.id, a.id, at(3)));
  expect(data.categories?.map((c) => c.id)).toEqual([extra.id, a.id, b.id]);
  expect(data.categories?.[1]).toMatchObject({
    createdAt: now,
    updatedAt: at(2),
    name: "Learning",
    icon: "book",
    color: "#4059bf",
  });
  expect(data.tasks[0]?.category).toBe("Learning");
  expect(decodeBackup(encodeBackup(data, now)).categories).toEqual(data.categories);
});
it("migrates legacy labels on tasks, clocks and orphan history exactly once, without inferring missing time", () => {
  const d = sampleData(now);
  d.tasks[0]!.category = "  PORTFOLIO ";
  d.tasks[1]!.category = "   ";
  d.history[0]!.intervals[0]!.category = "Previously used";
  Object.assign(d, startFocus(d, d.tasks[3]!.id, now));
  d.clock = pauseClock(d.clock!, at(1));
  const upgraded = migrateCategories(d, at(1));
  expect(upgraded.categories?.map((c) => c.name)).toEqual(["PORTFOLIO", "Learning", "Previously used"]);
  expect(upgraded.clock?.categoryId).toBe(upgraded.tasks[0]!.categoryId);
  expect(upgraded.clock?.intervals[0]?.categoryId).toBe(upgraded.clock?.categoryId);
  expect(upgraded.tasks[1]!.categoryId).toBeUndefined();
  expect(upgraded.history[0]!.intervals[0]!.categoryId).toBe(upgraded.categories?.[2]?.id);
  expect(migrateCategories(upgraded, at(3))).toBe(upgraded);
  const restored = decodeBackup(JSON.stringify({ version: 1, data: d }));
  expect(restored.categories).toHaveLength(3);
  expect(decodeBackup(encodeBackup(restored))).toEqual(restored);
  expect(d.tasks[0]!.category).toBe("  PORTFOLIO ");
});
it("splits a running task at the move, preserves paused allocations and exports the renamed category", () => {
  const { data, a, b, first } = setup();
  data.profile.mode = "stopwatch";
  Object.assign(data, startFocus(data, first.id, now));
  const session = data.clock!.id;
  Object.assign(data, moveTasks(data, [first.id], b.id, at(60)));
  expect(data.clock).toMatchObject({ id: session, since: at(60), categoryId: b.id });
  data.clock = pauseClock(data.clock!, at(90));
  Object.assign(data, moveTasks(data, [first.id], "", at(95)));
  expect(data.clock?.since).toBeNull();
  data.clock = resumeClock(data.clock!, at(100));
  Object.assign(data, finishFocus(data, at(105)));
  const spans = data.history[0]!.intervals;
  expect(spans.map((s) => [s.categoryId, (s.to - s.from) / minute])).toEqual([
    [a.id, 60],
    [b.id, 30],
    [undefined, 5],
  ]);
  Object.assign(data, saveCategory(data, { ...a, name: "Study" }, at(106)));
  expect(categoryName(data, spans[0]!)).toBe("Study");
  expect(historyCsv(data)).toContain('"Study"');
  expect(historyCsv(data)).toContain(a.id);
  expect(totalTime(spans)).toBe(95 * minute);
  expect(dataSchema.safeParse(data).success).toBe(true);
});
it("moves a selection, preserves links, reorders within the group, and retains completion attribution", () => {
  const { data, a, b, first, second } = setup();
  Object.assign(data, reorderTasks(data, [first, second], second.id, first.id));
  expect(data.tasks.map((i) => i.title)).toEqual(["Practice", "Later", "Read"]);
  Object.assign(data, toggleDone(data, first.id, first.date));
  Object.assign(data, moveTasks(data, [first.id, second.id], b.id, at(2)));
  expect(data.tasks[2]).toMatchObject({
    done: true,
    completedCategoryId: a.id,
    categoryId: b.id,
    queued: true,
  });
  expect(data.tasks[0]).toMatchObject({ categoryId: b.id, parent: first.id });
  expect(data.blocks[0]!.taskId).toBe(first.id);
  const copy = duplicateTask(data.tasks[2]!);
  expect(copy.id).not.toBe(first.id);
  expect(copy.done).toBe(false);
  expect(copy.completedCategoryId).toBeUndefined();
  expect(copy.categoryId).toBe(b.id);
  expect(recurring([{ ...data.tasks[2]!, repeat: "daily" }], "2026-10-02")[1]).toMatchObject({
    categoryId: b.id,
    completedCategoryId: undefined,
  });
});
it("restores only category-archived tasks, keeps removed history, and rejects broken references", () => {
  const { data, a, b, first, second } = setup();
  Object.assign(data, taskState(data, second.id, "archive"));
  Object.assign(data, archiveCategory(data, a.id, true, now));
  expect(data.tasks.filter((t) => t.archived)).toHaveLength(2);
  Object.assign(data, archiveCategory(data, a.id, false, at(1)));
  expect(data.tasks.filter((t) => t.archived).map((t) => t.id)).toEqual([second.id]);
  Object.assign(data, startFocus(data, first.id, at(2)));
  Object.assign(data, removeCategory(data, a.id, b.id, at(5)));
  expect(data.tasks.every((task) => task.categoryId !== a.id)).toBe(true);
  expect(data.clock?.intervals[0]?.categoryId).toBe(a.id);
  expect(data.clock?.categoryId).toBe(b.id);
  Object.assign(data, removeCategory(data, b.id, "", at(6)));
  Object.assign(data, finishFocus(data, at(7)));
  Object.assign(data, taskState(data, first.id, "remove"));
  expect(data.tasks[0]).toMatchObject({ archived: true, removed: true, category: "" });
  expect(data.tasks[1]?.archived).toBeFalsy();
  expect(data.tasks[2]?.parent).toBe(first.id);
  expect(dataSchema.safeParse(data).success).toBe(true);
  expect(decodeBackup(encodeBackup(data)).history).toEqual(data.history);
  expect(dataSchema.safeParse({ ...data, categories: [] }).success).toBe(false);
  expect(
    dataSchema.safeParse({ ...data, categories: [a, b, { ...a, id: crypto.randomUUID() }] }).success,
  ).toBe(false);
});

it("adopts a legacy edit under an archived name without losing recoverable tasks", () => {
  const { data, a, first } = setup();
  Object.assign(data, archiveCategory(data, a.id, true, at(1)));
  const fresh = { ...newTask("Offline capture", ""), category: " personal   development  " };
  data.tasks.push(fresh);
  const adopted = migrateCategories(data, at(5));
  expect(dataSchema.safeParse(adopted).success).toBe(true);
  expect(adopted.categories?.find((c) => c.id === a.id)?.status).toBe("active");
  expect(adopted.tasks.find((t) => t.id === first.id)).toMatchObject({ archived: true });
  expect(adopted.tasks.at(-1)).toMatchObject({ categoryId: a.id, category: a.name });
  expect(migrateCategories(adopted, at(6))).toBe(adopted);
});

it.each(["pomodoro", "flowtime", "stopwatch"] as const)(
  "keeps %s history exact across a legacy move, rename and pause",
  (mode) => {
    const { data, a, b, first } = setup();
    data.profile = { ...data.profile, mode };
    Object.assign(data, startFocus(data, first.id, now));
    // An older client changed just the label. Split at first observation, once.
    data.tasks[0] = { ...first, category: b.name, categoryId: undefined };
    const next = migrateCategories(data, at(4));
    expect(next.clock?.intervals).toEqual([
      { from: now, to: at(4), taskId: first.id, category: a.name, categoryId: a.id },
    ]);
    expect(next.clock?.categoryId).toBe(b.id);
    Object.assign(next, saveCategory(next, { ...b, name: "Projects" }, at(5)));
    expect(next.clock?.since).toBe(at(4));
    next.clock = pauseClock(next.clock!, at(8));
    Object.assign(next, moveTasks(next, [first.id], "", at(11)));
    next.clock = resumeClock(next.clock!, at(14));
    const intervals = finishFocus(next, at(15)).history![0]!.intervals;
    expect(intervals.map((i) => [i.categoryId, (i.to - i.from) / minute])).toEqual([
      [a.id, 4],
      [b.id, 4],
      [undefined, 1],
    ]);
  },
);
