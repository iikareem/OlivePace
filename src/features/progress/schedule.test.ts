import { expect, it } from "vitest";
import { emptyData, type Habit } from "../workspace/model";
import { rewardsFor } from "../garden/rewards";
import { habitPeriod, changeSchedule, scheduled, targetLimit } from "./progress";
import { dataSchema } from "../data/schema";

const daily = [0, 1, 2, 3, 4, 5, 6];
const practice: Habit = {
  id: "read", title: "Read", since: "2026-02-01", days: [1], target: 5,
  period: "month", checks: ["2026-02-02", "2026-02-09", "2026-02-16", "2026-02-23"], rest: [],
};

it("adjusts a five-Monday target only in short months and grants one period bonus", () => {
  expect(habitPeriod(practice, "2026-02-19", "en")).toMatchObject({
    first: "2026-02-01", until: "2026-03-01", target: 4,
  });
  expect(habitPeriod(practice, "2026-03-12", "en").target).toBe(5);
  const data = { ...emptyData(), habits: [practice] };
  expect(rewardsFor(data).xp).toBe(70);
  expect(habitPeriod({ ...practice, target: 31, days: daily }, "2028-02-01", "en").target).toBe(29);
  expect(habitPeriod({ ...practice, target: 31, days: daily }, "2027-02-01", "en").target).toBe(28);
  expect(targetLimit("month", [1, 3, 5])).toBe(14);
  expect(targetLimit("month", [1, 2, 3])).toBe(15);
});

it("keeps calendar boundaries for the first week and month without allowing early checks", () => {
  const midweek = { ...practice, since: "2026-02-18", period: "week" as const, days: daily, target: 2 };
  expect(habitPeriod(midweek, midweek.since, "ar-EG").first).toBe("2026-02-14");
  expect(habitPeriod(midweek, midweek.since, "en").first).toBe("2026-02-15");
  expect(habitPeriod({ ...midweek, period: "month" }, midweek.since, "en").first).toBe("2026-02-01");
  expect(scheduled(midweek, "2026-02-17")).toBe(false);
});

it("anchors custom periods in local calendar dates, including across an offset or year change", () => {
  const habit: Habit = { ...practice, period: "custom", every: 10, days: daily,
    since: "2026-03-06", checks: ["2026-03-06","2026-03-10","2026-03-11","2026-03-14","2026-03-15","2026-03-16"] };
  expect(habitPeriod(habit, "2026-03-15", "ar-EG")).toMatchObject({ first: "2026-03-06", until: "2026-03-16", target: 5 });
  expect(habitPeriod(habit, "2026-03-16", "en").first).toBe("2026-03-16");
  expect(habitPeriod({ ...habit, since: "2026-12-28" }, "2027-01-05", "en").until).toBe("2027-01-07");
  expect(rewardsFor({ ...emptyData(), habits: [habit] }).xp).toBe(90);
});

it("applies edits today, preserves earlier weeks, and replaces same-day corrections", () => {
  const original: Habit = { ...practice, period: undefined, target: 1, days: [1] };
  const changed = changeSchedule(original, { period: "month", target: 12, days: daily }, "2026-02-24");
  expect(habitPeriod(changed, "2026-02-16", "en")).toMatchObject({ first: "2026-02-15", until: "2026-02-22", target: 1 });
  expect(habitPeriod(changed, "2026-02-25", "en").first).toBe("2026-02-24");
  expect(scheduled(changed, "2026-02-17")).toBe(false);
  expect(scheduled(changed, "2026-02-24")).toBe(true);
  expect(rewardsFor({ ...emptyData(), habits: [changed] }).xp).toBe(160);
  const again = changeSchedule(changed, { period: "custom", target: 3, every: 8, days: daily }, "2026-02-24");
  expect(again.previous).toHaveLength(1);
  expect(habitPeriod(again, "2026-02-24", "en").until).toBe("2026-03-04");
  expect(changeSchedule(again, again, "2026-02-25")).toEqual(again);
  expect(dataSchema.safeParse({ ...emptyData(), habits: [again] }).success).toBe(true);
});

it("an incomplete prior cycle cannot gain a bonus by changing schedules", () => {
  const start: Habit = { ...practice, period: "week", days: daily, target: 3, checks: ["2026-02-02"] };
  const changed = changeSchedule(start, { period: "month", days: daily, target: 2 }, "2026-02-03");
  expect(rewardsFor({ ...emptyData(), habits: [changed] }).xp).toBe(10);
  expect(rewardsFor({ ...emptyData(), habits: [{ ...changed, checks: [...start.checks,"2026-02-03","2026-02-04"] }] }).xp).toBe(60);
});

it("rejects impossible targets, invalid durations and unordered history", () => {
  const valid = (habit: Habit) => dataSchema.safeParse({ ...emptyData(), habits: [habit] }).success;
  expect(valid(practice)).toBe(true);
  expect(valid({ ...practice, period: "week" })).toBe(false);
  expect(valid({ ...practice, target: 6 })).toBe(false);
  expect(valid({ ...practice, period: "custom", every: 0 })).toBe(false);
  expect(valid({ ...practice, period: "custom", every: 2, days: daily })).toBe(false);
  expect(valid({ ...practice, previous: [{ days: daily, target: 1, until: practice.since }] })).toBe(false);
});
