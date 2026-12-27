import { expect, it } from "vitest";
import { emptyData, newTask } from "../workspace/model";
import { minute } from "../focus/clock";
import { rewardsFor, purchase, companionMood } from "./rewards";

it("credits once, reconciles edits and never charges twice for a cosmetic", () => {
  const data = emptyData();
  data.history = [
    {
      id: "work",
      day: "2026-04-15",
      finished: 500 * minute,
      mode: "manual",
      intervals: [{ from: 0, to: 500 * minute, taskId: null }],
    },
  ];
  data.history.push(data.history[0]!);
  expect(rewardsFor(data)).toMatchObject({ xp: 500, level: 2, coins: 10 });
  Object.assign(data, purchase(data, "clay"));
  expect(purchase(data, "clay")).toEqual({});
  expect(rewardsFor(data).coins).toBe(0);
  data.history = [];
  expect(rewardsFor(data).xp).toBe(0);
});
it("adds independent task, habit, milestone, goal and weekly reflection credits", () => {
  const d = emptyData();
  d.tasks = [{ ...newTask("One", "2026-02-04"), done: true }];
  d.habits = [
    { id: "h", title: "Read", days: [1], checks: ["2026-02-02"], target: 1, since: "2026-02-01", rest: [] },
  ];
  d.goals = [
    { id: "g", title: "Finish", due: "", done: false, milestones: [{ id: "m", title: "M", done: true }] },
  ];
  d.reviews = { "week-2026-02-01": "Reflection", "week-2026-02-01-next": "Later" };
  expect(rewardsFor(d).xp).toBe(10 + 10 + 30 + 50 + 100 + 20);
});
it("keeps reactions optional and retains garden progress through an absence", () => {
  const d = emptyData();
  const day = "2026-02-02";
  d.tasks = [{ ...newTask("One", day), done: true, completed: day }];
  expect(companionMood(d)).toBe("quiet");
  d.rewards = "full";
  expect(companionMood(d)).toBe("achievement");
  d.clock = {
    id: "a",
    phase: "focus",
    mode: "flowtime",
    intervals: [],
    since: 1,
    started: 1,
    target: null,
    taskId: null,
  };
  expect(companionMood(d)).toBe("focus");
  d.clock.phase = "break";
  expect(companionMood(d)).toBe("break");
  d.rewards = "off";
  expect(companionMood(d)).toBe("hidden");
  d.clock = null;
  d.rewards = "full";
  d.tasks.push({ ...newTask("Return", "2026-11-10"), done: true, completed: "2026-11-10" });
  expect(rewardsFor(d)).toMatchObject({ xp: 20, streak: 1 });
});
it("joins overlapping calendar days across a long session without losing split seconds", () => {
  const d = emptyData();
  const from = +new Date("2026-01-01T23:59:30"),
    to = +new Date("2026-01-03T00:00:30");
  d.history = [
    {
      id: "one",
      mode: "stopwatch",
      day: "2026-01-03",
      finished: to,
      intervals: [{ from, to, taskId: null }],
    },
  ];
  d.tasks = [{ ...newTask("Three", "2026-01-04"), done: true, completed: "2026-01-04" }];
  expect(rewardsFor(d)).toMatchObject({ streak: 4, minutes: (to - from) / minute });
});
