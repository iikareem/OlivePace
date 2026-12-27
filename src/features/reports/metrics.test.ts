import { expect, it } from "vitest";
import { reportPeriod, summarize } from "./metrics";
import { minute } from "../focus/clock";

it("splits a session across local midnight without rounding or duplicating categories", () => {
  const from = +new Date("2026-05-12T23:50");
  const to = +new Date("2026-05-13T00:15");
  const rows = summarize(
    [
      {
        id: "1",
        mode: "pomodoro",
        intervals: [{ from, to, taskId: null }],
        day: "2026-05-13",
        finished: to,
      },
    ],
    "2026-05-12",
    "2026-05-14",
  );
  expect(rows.days.get("2026-05-12")?.ms).toBe(10 * minute);
  expect(rows.days.get("2026-05-13")?.ms).toBe(15 * minute);
  for (const buckets of [rows.hours, rows.tasks, rows.categories, rows.activities]) {
    expect(Array.from(buckets.values()).reduce((sum, b) => sum + b.ms, 0)).toBe(25 * minute);
  }
  expect(summarize([], "2026-05-12", "2026-05-14").total).toBe(0);
});
it("balances assigned and uncategorized time and separates ratings from duration", () => {
  const day = "2026-05-12";
  const start = +new Date(day + "T08:45");
  const a = {
    id: "1",
    mode: "pomodoro" as const,
    activity: "Study",
    day,
    rating: 3,
    finished: start + 25 * minute,
    intervals: [
      { from: start, to: start + 15 * minute, taskId: "a", category: "Portfolio" },
      { from: start + 15 * minute, to: start + 25 * minute, taskId: "b" },
    ],
  };
  const b = {
    id: "2",
    mode: "manual" as const,
    day,
    rating: 5,
    finished: start + 30 * minute,
    intervals: [{ from: start + 25 * minute, to: start + 30 * minute, taskId: null }],
  };
  const unrated = {
    id: "3",
    mode: "stopwatch" as const,
    day,
    finished: start + 50 * minute,
    intervals: [{ from: start + 45 * minute, to: start + 50 * minute, taskId: "a", category: "Portfolio" }],
  };
  const rows = summarize([a, b, unrated], "2026-05-10", "2026-05-17");
  expect(rows.total).toBe(35 * minute);
  expect(rows.quality).toBe(4);
  expect(rows.tasks.get("a")?.ms).toBe(20 * minute);
  expect(rows.hours.get("8")?.ms).toBe(15 * minute);
  expect(rows.activities.get("")?.ms).toBe(10 * minute);
  expect(rows.categories.get("")?.ms).toBe(15 * minute);
  expect(rows.categories.get("Portfolio")?.ids).toEqual(new Set(["1", "3"]));
  for (const groups of [rows.days, rows.hours, rows.tasks, rows.categories, rows.activities]) {
    expect([...groups.values()].reduce((sum, g) => sum + g.ms, 0)).toBe(rows.total);
  }
  const empty = summarize([a, b, unrated], "2026-05-17", "2026-05-24");
  expect(empty).toMatchObject({ quality: null, total: 0, entries: [] });
});

it("handles leap months and weeks that cross calendar years", () => {
  const february = reportPeriod("2024-02-29", true, "en");
  expect(february.dates).toHaveLength(29);
  expect(february).toMatchObject({ previous: "2024-01-01", until: "2024-03-01" });
  expect(reportPeriod("2026-01-01", false, "ar-EG")).toMatchObject({
    first: "2025-12-27",
    until: "2026-01-03",
  });
});
