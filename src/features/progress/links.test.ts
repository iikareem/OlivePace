import { expect, it } from "vitest";
import { assignCategory, createCategory, moveTasks, toggleDone } from "../planning/categories";
import { emptyData, goalProgress, habitSources, newTask, savedHabitSources, type Goal, type Habit } from "../workspace/model";
import { upgradeLegacyQueue } from "../sync/category-upgrade";
import { enqueue, materialize } from "../sync/state";
import { dataSchema } from "../data/schema";
import { decodeBackup, encodeBackup } from "../data/backup";

const day = "2026-12-05";
const study = createCategory("Study", 0);
const garden = createCategory("Garden", 0);
const habit: Habit = { id: "h", title: "Read", days: [0,1,2,3,4,5,6], target: 12, since: day, period: "month",
  checks: [], rest: [], categoryIds: [study.id] };
const goal: Goal = { id: "g", title: "Learn", due: "", done: false, milestones: [], categoryIds: [study.id] };

it("retains saved credit during time or note edits and rechecks when the recorded category changes", () => {
  const task = newTask("Read", day);
  const span = { from: 0, to: 20, taskId: task.id, ...assignCategory(study) };
  const record = { intervals: [span], habitIds: ["h"] };
  const latest = { ...emptyData(), tasks: [task], habits: [{ ...habit, archived: true }] };
  expect(savedHabitSources(latest, [{ ...span, to: 21 }], record)).toEqual(["h"]);
  expect(savedHabitSources(latest, [{ ...span, ...assignCategory(garden) }], record)).toEqual([]);
});

it("remaps offline category links together with the catalog during a legacy cache upgrade", () => {
  const remote = createCategory("Study", 1);
  const cached = enqueue({ owner:"a", base:emptyData(), revision:1, queue:[] },
    { categories:[study], habits:[habit], goals:[goal] });
  const updated = upgradeLegacyQueue(cached, { ...emptyData(), categories:[remote] }, 1);
  expect(materialize(updated!)).toMatchObject({ habits:[{ categoryIds:[remote.id] }], goals:[{ categoryIds:[remote.id] }] });
});

it("credits new sessions during a legacy upgrade without rewriting old sessions, retries or restores", () => {
  const task = { ...newTask("Read", day), ...assignCategory(study) };
  const span = { from: 1, to: 21, taskId: task.id, ...assignCategory(study) };
  const saved = { id: "old", day, mode: "manual" as const, finished: 21, intervals: [span], habitIds: [] };
  const fresh = { ...saved, id: "new", finished: 42, intervals: [{ ...span, from: 22, to: 42 }] };
  const base = { ...emptyData(), tasks: [task], history: [saved], categories: [study],
    habits: [{ ...habit, period: undefined, target: 7, categoryIds: undefined }] };
  const cache = { owner: "a", format: 3 as const, revision: 1, base, queue: [] };
  const first = enqueue(cache, { history: [fresh, saved] });
  const second = enqueue(first, { history: [{ ...fresh, note: "Notes" }, saved] });
  const remote = { ...base, habits: [habit] };
  const updated = upgradeLegacyQueue(second, remote, 1000)!;
  expect(updated.queue[0]?.patch.history?.[0]?.habitIds).toEqual(["h"]);
  expect(materialize(updated).history.map(s => s.habitIds)).toEqual([["h"], []]);
  const restored = enqueue(cache, { ...base, history: [fresh, saved] }, true);
  expect(materialize(upgradeLegacyQueue(restored, remote, 1000)!).history[0]?.habitIds).toEqual([]);
  const changed = enqueue(cache, { habits: [{ ...base.habits[0]!, target: 2 }] });
  expect(upgradeLegacyQueue(changed, remote, 1000)).toBeNull();
});

it("counts the union of current task links and category completions, even across moves", () => {
  const d = emptyData();
  d.categories = [study, garden];
  d.goals = [goal];
  const task = { ...newTask("Study", day), ...assignCategory(study), goals: ["g"] };
  d.tasks = [task];
  Object.assign(d, toggleDone(d, task.id, day));
  const next = { ...newTask("Next", day), ...assignCategory(study) };
  d.tasks.push(next);
  expect(goalProgress(d, goal)).toBe(0.5);
  Object.assign(d, moveTasks(d, [task.id], garden.id, 1));
  d.tasks[0]!.goals = [];
  expect(goalProgress(d, goal)).toBe(0.5);
  Object.assign(d, moveTasks(d, [next.id], garden.id, 2));
  expect(goalProgress(d, goal)).toBe(1);
  expect(goalProgress(d, { ...goal, milestones: [{ id:"m", title:"Checkpoint", done:false }] })).toBe(0);
  Object.assign(d, toggleDone(d, task.id, day));
  expect(goalProgress(d, goal)).toBe(0);
});

it("uses recorded interval categories for habit credit, deduplicates direct links and skips archived habits", () => {
  const task = { ...newTask("Read", day), ...assignCategory(garden) };
  const span = { from: 0, to: 20, taskId: task.id, ...assignCategory(study) };
  expect(habitSources([task], [span], [habit])).toEqual(["h"]);
  expect(habitSources([task], [{ ...span, categoryId: undefined }], [habit])).toEqual([]);
  expect(habitSources([{ ...task, habits: ["h"] }], [span, span], [habit])).toEqual(["h"]);
  expect(habitSources([task], [span], [{ ...habit, archived: true }])).toEqual([]);
});

it("round-trips planning metadata and rejects duplicate and unknown category IDs", () => {
  const d = { ...emptyData(), tasks: [{ ...newTask("Study", ""), pinnedOn: day }],
    habits: [habit], goals: [goal], categories: [study] };
  const raw = encodeBackup(d);
  expect(JSON.parse(raw).version).toBe(3);
  expect(decodeBackup(raw)).toMatchObject({ tasks: [{ pinnedOn: day }],
    habits: [{ categoryIds:[study.id], period:"month", target:12 }], goals:[{ categoryIds:[study.id] }] });
  expect(dataSchema.safeParse({ ...d, categories: [] }).success).toBe(false);
  expect(dataSchema.safeParse({ ...d, goals: [{ ...goal, categoryIds:[study.id,study.id] }] }).success).toBe(false);
});
