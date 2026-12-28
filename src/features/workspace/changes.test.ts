import { expect, it } from "vitest";
import { mergeDraft } from "./changes";
import { newTask, type Habit } from "./model";
import { linkTasks } from "../progress/progress";

it("keeps a remote completion and check-in when an open editor renames a task or habit", () => {
  const day = "2026-06-10";
  const task = newTask("Draft", day);
  const habit: Habit = { id: "h", title: "Write", target: 1, days: [1], rest: [], since: day, checks: [] };
  expect(
    mergeDraft(task, { ...task, title: "Final" }, { ...task, done: true, completed: day }),
  ).toMatchObject({
    title: "Final",
    done: true,
    completed: day,
  });
  expect(mergeDraft(habit, { ...habit, title: "Reflect" }, { ...habit, checks: [day] })).toMatchObject({
    title: "Reflect",
    checks: [day],
  });
  expect(linkTasks([{ ...task, habits: ["h"] }], "habits", "h", [], [task])[0]!.habits).toEqual(["h"]);
  expect(
    linkTasks([{ ...task, habits: ["h"] }], "habits", "h", [], [{ ...task, habits: ["h"] }])[0]!.habits,
  ).toEqual([]);
});
it("blocks simultaneous edits of one field and never revives missing items", () => {
  const task = newTask("Original", "2026-06-10");
  const draft = { ...task, title: "Local" };
  expect(mergeDraft(task, draft, { ...task, title: "Remote" })).toBeNull();
  expect(mergeDraft(task, draft, { ...task, archived: true })).toBeNull();
  expect(mergeDraft(task, draft, undefined)).toBeNull();
});
