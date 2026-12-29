import { describe, expect, it } from "vitest";
import { minute } from "../focus/clock";
import {
  assignCategory,
  createCategory,
  moveTasks,
  removeCategory,
  saveCategory,
  toggleDone,
} from "../planning/categories";
import { dayStart, emptyData, newTask, type Data } from "../workspace/model";
import { breakdown, filterRow, metricAllowed, sortRows } from "./breakdown";
import { reportWindow, summarize } from "./metrics";

const day = "2026-03-08";
const next = "2026-03-09";
const at = (minutes: number) => dayStart(day) + minute * minutes;
function fixture() {
  const a = createCategory("Personal Development", at(0));
  const b = createCategory("Work", at(0));
  const t = { ...newTask("Read", day), minutes: 60, ...assignCategory(a) };
  const s = { ...newTask("Write", day), minutes: 10, ...assignCategory(b) };
  const data: Data = {
    ...emptyData(),
    tasks: [t, s],
    categories: [a, b],
    history: [
      {
        id: "one",
        day,
        finished: at(90),
        activity: "Study",
        mode: "stopwatch",
        rating: 4,
        intervals: [
          { from: at(0), to: at(40), taskId: t.id, ...assignCategory(a) },
          { from: at(40), to: at(60), taskId: t.id, ...assignCategory(a) },
          { from: at(60), to: at(90), taskId: t.id, ...assignCategory(b) },
        ],
      },
    ],
  };
  Object.assign(data, toggleDone(data, t.id, day));
  Object.assign(data, moveTasks(data, [t.id], b.id, at(60)));
  return { data, a, b, t, s };
}

describe("insight periods", () => {
  it("resolves each preset using inclusive civil dates and local week boundaries", () => {
    const start = "2026-01-01";
    const outcomes = {
      today: [start, "2026-01-02"],
      yesterday: ["2025-12-31", start],
      week: ["2025-12-28", "2026-01-04"],
      lastWeek: ["2025-12-21", "2025-12-28"],
      month: [start, "2026-02-01"],
      lastMonth: ["2025-12-01", start],
      year: [start, "2027-01-01"],
      custom: ["2024-02-28", "2024-03-01"],
    } as const;
    for (const key of Object.keys(outcomes) as (keyof typeof outcomes)[]) {
      const range = reportWindow(start, key, "en", "2024-02-28", "2024-02-29")!;
      expect([range.first, range.until]).toEqual(outcomes[key]);
    }
    expect(reportWindow(start, "week", "ar-EG")?.first).toBe("2025-12-27");
    expect(reportWindow(start, "custom", "en", next, day)).toBeNull();
    expect(reportWindow(start, "custom", "en", "2026-02-30", next)).toBeNull();
    expect(reportWindow(day, "custom", "en", "", "")).toBeNull();
  });
  it("clips to local midnight on an offset-change day, including repeated hours", () => {
    for (const [start, end] of [
      [day, next],
      ["2026-11-01", "2026-11-02"],
    ] as const) {
      const from = dayStart(start) - 10 * minute;
      const to = dayStart(end) + 15 * minute;
      const data = [
        {
          id: "long",
          day: start,
          mode: "manual" as const,
          finished: to,
          intervals: [{ from, to, taskId: null }],
        },
      ];
      const metrics = summarize(data, start, end);
      const expected = dayStart(end) - dayStart(start);
      expect(metrics.total).toBe(expected);
      expect([...metrics.hours.values()].reduce((n, b) => n + b.ms, 0)).toBe(expected);
      expect(metrics.portions.get("long")?.[0]).toMatchObject({ from: dayStart(start), to: dayStart(end) });
      expect(summarize(data, start, end, { hour: 1 }).total).toBe(metrics.hours.get("1")?.ms);
    }
  });
});

it("preserves 60 + 30 over a move, rename and removal, and drills to only selected intervals", () => {
  const { data, a, b, t } = fixture();
  Object.assign(data, saveCategory(data, { ...a, name: "Self study" }, at(91)));
  Object.assign(data, removeCategory(data, a.id, "", at(92)));
  const root = breakdown(data, day, next, "categories", {});
  expect(root.metrics.total).toBe(90 * minute);
  const row = root.rows.find((r) => r.id === a.id)!;
  expect(row).toMatchObject({
    ms: 60 * minute,
    completed: 1,
    remaining: 0,
    estimate: 60 * minute,
    average: 60 * minute,
    sessions: 1,
  });
  expect(row.share).toBeCloseTo(2 / 3);
  expect(root.rows.find((r) => r.id === b.id)).toMatchObject({ ms: 30 * minute, remaining: 1, completed: 0 });
  const scope = filterRow({}, "categories", row, "ms");
  const child = breakdown(data, day, next, "tasks", scope);
  expect(child.rows).toHaveLength(1);
  expect(child.rows[0]).toMatchObject({ id: t.id, ms: 60 * minute });
  const detail = filterRow(scope, "tasks", child.rows[0]!, "ms");
  const metrics = summarize(data.history, day, next, detail);
  expect(metrics.portions.get("one")).toHaveLength(2);
  expect(metrics.entries[0]!.intervals).toHaveLength(3);
  expect(metrics.total).toBe(60 * minute);
  expect(data.history[0]?.intervals[0]?.category).toBe("Personal Development");
});
it("counts split sessions only once by the largest contribution and handles ties, filters and activities", () => {
  const { data, a, b, t, s } = fixture();
  data.history.push({
    id: "two",
    day,
    mode: "manual",
    finished: at(140),
    activity: "Planning",
    intervals: [
      { from: at(100), to: at(110), taskId: s.id, ...assignCategory(b) },
      { from: at(110), to: at(120), taskId: t.id, ...assignCategory(a) },
      { from: at(120), to: at(140), taskId: null },
    ],
  });
  const selected = { categories: [a.id, b.id] };
  for (const key of ["categories", "tasks", "activities"] as const) {
    const { metrics, rows } = breakdown(data, day, next, key, selected);
    expect(metrics.total).toBe(110 * minute);
    expect(rows.reduce((sum, r) => sum + r.primary, 0)).toBe(2);
    expect(rows.reduce((sum, r) => sum + r.ms, 0)).toBe(metrics.total);
    expect(metrics.entries).toHaveLength(2);
    expect(metrics.quality).toBe(4);
  }
  const { rows } = breakdown(data, day, next, "categories", selected);
  expect(rows.find((r) => r.id === b.id)).toMatchObject({ primary: 1, sessions: 2, average: 20 * minute });
  const scope = filterRow(selected, "categories", rows.find((r) => r.id === b.id)!, "primary");
  expect(summarize(data.history, day, next, scope).entries.map((e) => e.id)).toEqual(["two"]);
  expect(breakdown(data, day, next, "tasks", { categories: [""] }).metrics.total).toBe(20 * minute);
  expect(breakdown(data, day, next, "tasks", { activity: "Study" }).metrics.total).toBe(90 * minute);
  expect(metricAllowed("activities", "completed")).toBe(false);
  expect(metricAllowed("tasks", "primary")).toBe(true);
  expect(sortRows(rows, "ms", "asc").map((r) => r.id)).toEqual([b.id, a.id]);
  expect(sortRows(rows, "ms", "desc").map((r) => r.id)).toEqual([a.id, b.id]);
});
it("counts dated completions without a timer, preserves unassigned snapshots, and never invents a completion date", () => {
  const { data, a } = fixture();
  const task = newTask("No time", day);
  data.tasks = [task, { ...newTask("Unknown", ""), done: true }];
  data.history = [];
  Object.assign(data, toggleDone(data, task.id, day));
  Object.assign(data, moveTasks(data, [task.id], a.id, at(1)));
  expect(breakdown(data, day, next, "categories", {}).rows.find((r) => r.id === "")).toMatchObject({
    completed: 1,
    ms: 0,
  });
  expect(
    breakdown(data, day, next, "tasks", { categories: [a.id] }).rows.filter((r) => r.completed),
  ).toHaveLength(0);
  expect(breakdown(data, next, "2026-03-10", "tasks", {}).rows.filter((r) => r.completed)).toHaveLength(0);
  expect(breakdown(data, day, next, "activities", {}).rows).toEqual([]);
});
