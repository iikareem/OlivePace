import { expect, it } from "vitest";
import { fixture, FIXTURE_NOW } from "../design/fixture";
import type { Data } from "@/features/workspace/model";
import { duplicate, match, nextTasks, suggestCategory, suggestMinutes, usedMost } from "./suggest";

const data = fixture("en");

it("suggests a category only when it clearly leads", () => {
  const leading = {
    ...data,
    tasks: [
      ...data.tasks,
      { id: "a", title: "Paint the cover art", done: false, date: "", minutes: 0, priority: 0, category: "Design", categoryId: data.categories![1]!.id },
      { id: "b", title: "Cover letter draft", done: false, date: "", minutes: 0, priority: 0, category: "Design", categoryId: data.categories![1]!.id },
    ],
  };
  expect(suggestCategory("New cover art", leading, FIXTURE_NOW)?.name).toBe("Design");
  expect(suggestCategory("Notes", data, FIXTURE_NOW)).toBeNull();
  const contested = {
    ...leading,
    tasks: [
      ...leading.tasks,
      { id: "c", title: "Cover the plants", done: false, date: "", minutes: 0, priority: 0, category: "Admin", categoryId: data.categories![3]!.id },
      { id: "d", title: "Cover the bike", done: false, date: "", minutes: 0, priority: 0, category: "Admin", categoryId: data.categories![3]!.id },
    ],
  };
  expect(suggestCategory("New cover", contested, FIXTURE_NOW)).toBeNull();
});

it("takes minutes from the latest finished task with the same name, rounded to 5", () => {
  const history = {
    ...data,
    tasks: [
      ...data.tasks,
      { id: "sketch", title: "Sketch covers", done: true, date: "", minutes: 0, priority: 0, category: "Design", categoryId: data.categories![1]!.id, completed: "2026-12-30" },
      { id: "open-sketch", title: "Sketch covers", done: false, date: "", minutes: 0, priority: 0, category: "Design", categoryId: data.categories![1]!.id },
    ],
    history: [
      ...data.history,
      {
        id: "done-sketch-a",
        mode: "pomodoro" as const,
        day: "2026-12-29",
        finished: Date.parse("2026-12-29T11:00:00+02:00"),
        rating: 4,
        intervals: [{ from: Date.parse("2026-12-29T10:40:00+02:00"), to: Date.parse("2026-12-29T11:00:00+02:00"), taskId: "sketch", category: "Design", categoryId: data.categories![1]!.id }],
      },
      {
        id: "done-sketch-b",
        mode: "pomodoro" as const,
        day: "2026-12-30",
        finished: Date.parse("2026-12-30T11:00:00+02:00"),
        rating: 4,
        intervals: [{ from: Date.parse("2026-12-30T10:38:00+02:00"), to: Date.parse("2026-12-30T11:00:00+02:00"), taskId: "sketch", category: "Design", categoryId: data.categories![1]!.id }],
      },
      {
        id: "open-sketch-session",
        mode: "pomodoro" as const,
        day: "2026-12-31",
        finished: Date.parse("2026-12-31T09:00:00+02:00"),
        rating: 4,
        intervals: [{ from: Date.parse("2026-12-31T08:00:00+02:00"), to: Date.parse("2026-12-31T09:00:00+02:00"), taskId: "open-sketch", category: "Design", categoryId: data.categories![1]!.id }],
      },
    ],
  };
  expect(suggestMinutes("Sketch covers", history)).toBe(40);
  expect(suggestMinutes("  sketch COVERS ", history)).toBe(40);
  expect(suggestMinutes("Write the project introduction", data)).toBeNull();
  const again = {
    ...history,
    tasks: [
      ...history.tasks,
      { id: "sketch-new", title: "Sketch covers", done: true, archived: true, date: "", minutes: 0, priority: 0, category: "Design", completed: "2026-12-31" },
    ],
    history: [
      ...history.history,
      { ...history.history[0]!, id: "short", intervals: [{ from: FIXTURE_NOW - 60_000, to: FIXTURE_NOW, taskId: "sketch-new" }] },
    ],
  };
  expect(suggestMinutes("Sketch covers", again)).toBe(5);
});

it("finds a duplicate only for a long prefix or an exact open name", () => {
  expect(duplicate("Write the project introduction", data)?.id).toBe("intro");
  expect(duplicate("Write th", data)?.id).toBe("intro");
  expect(duplicate("Write t", data)).toBeNull();
  expect(duplicate("Outline the portfolio", data)).toBeNull();
});

it("matches Arabic letter variants and ranks word starts first", () => {
  expect(match("إجتماع", "اجتماع الفريق")).toEqual({ rank: 0, from: 0, to: 6 });
  expect(match("ject", "Write the project introduction")?.rank).toBe(1);
  expect(match("pro", "Write the project introduction")?.rank).toBe(0);
});

it("marks the matching letters of the original label", () => {
  const cut = (query: string, label: string) => {
    const hit = match(query, label)!;
    return label.slice(hit.from, hit.to);
  };
  expect(cut("caf", "Le Café")).toBe("Caf");
  expect(cut("cafe n", "Le Cafe\u0301 Noir")).toBe("Cafe\u0301 N");
  expect(cut("اجتماع", "حضّر الإِجتماع")).toBe("إِجتماع");
  expect(cut("study", "Case study")).toBe("study");
  expect(match("port", "Airport portfolio")).toEqual({ rank: 0, from: 8, to: 12 });
});

it("names the category with the most focus in the last 14 days", () => {
  expect(usedMost(data, FIXTURE_NOW)?.name).toBe("Portfolio");
  expect(usedMost(data, FIXTURE_NOW + 40 * 86_400_000)).toBeNull();
  const archived: Data = { ...data, categories: data.categories!.map((item) => item.name === "Portfolio" ? { ...item, status: "archived" } : item) };
  expect(usedMost(archived, FIXTURE_NOW)?.name).toBe("Design");
});

it("offers the first queued task, then the task of the current block", () => {
  expect(nextTasks(data, FIXTURE_NOW)).toMatchObject({ next: { id: "intro" }, block: null });
  const afternoon = Date.parse("2026-12-31T14:30:00+02:00");
  expect(nextTasks(data, afternoon)).toMatchObject({ next: { id: "intro" }, block: { id: "images" } });
  expect(nextTasks({ ...data, tasks: [], blocks: [] }, FIXTURE_NOW)).toEqual({ next: null, block: null });
});
