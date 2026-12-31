import { expect, it } from "vitest";
import { fixture, FIXTURE_NOW as now } from "../design/fixture";
import { withState } from "../design/states";
import { panelTasks } from "../panel-host";
import { panelDay, checkDay } from "./day";

it("puts selection before late tasks, then uses Today order and caps rows", () => {
  const data = fixture("en");
  data.tasks.push({ ...data.tasks[0]!, id: "late", date: "2026-12-30" }, { ...data.tasks[0]!, id: "extra" });
  const day = panelDay(data, now, "en");
  expect(day.tasks.map(t => t.id)).toEqual(["intro", "late", "images", "notes"]);
  expect(day.total).toBe(6);
  expect(day.habits.map(h => h.id)).toEqual(["practice", "read", "walk"]);
  expect(day.next?.title).toBe("Project introduction");
  expect(panelDay(data, now + 20 * 60000, "en").next).toEqual(day.next);
  expect(panelDay(data, now + 86400000, "en").date).toBe("2027-01-01");
});

it("checks tasks, repeating tasks and habits using the displayed date and desired state", () => {
  const data = fixture("en");
  const base = { day: "2026-12-31", done: true, kind: "task" as const, id: "notes" };
  const patch = checkDay(data, base, now)!;
  expect(patch.tasks?.find(t => t.id === "notes")?.done).toBe(true);
  expect(patch.tasks?.find(t => t.id === "notes")?.repeat).toBe("weekly");
  expect(checkDay(data, { ...base, id: "intro" }, now)?.tasks?.[0]?.done).toBe(true);
  expect(checkDay(data, { ...base, id: "missing" }, now)).toBeUndefined();
  expect(checkDay(data, base, now + 86400000)).toBeUndefined();
  expect(checkDay(data, { ...base, kind: "habit", id: "walk" }, now)?.habits?.find(h => h.id === "walk")?.checks).toContain(base.day);
});

it("has the tasks pinned for today on the web", () => {
  const data = withState(fixture("en"), ["web"]);
  const shown = ["intro", "images", "notes", "outline", "far", "undated"];
  expect(panelDay(data, now, "en").total).toBe(shown.length);
  expect(panelTasks(data, now, "en").map((task) => task.id)).toEqual(shown.filter((id) => id !== "outline"));
  // A pin lasts until midnight.
  expect(panelTasks(data, now + 86400000, "en").map((task) => task.id)).toEqual(["intro", "images", "notes"]);
});
