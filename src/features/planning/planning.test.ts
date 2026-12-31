import { expect, it } from "vitest";
import { newTask } from "../workspace/model";
import { recurring, reorder, blocksOn, forToday, pinForToday } from "./planning";
import { duplicateTask } from "./categories";

it("pins eligible tasks once without rescheduling, queueing or changing task identity", () => {
  const day = "2026-12-29";
  const future = { ...newTask("Later", "2027-01-01"), dueTime: "18:30", queued: true };
  const today = newTask("Due", day);
  const overdue = newTask("Late", "2026-12-28");
  const undated = newTask("Any time", "");
  const closed = { ...newTask("Closed", ""), done: true };
  const hidden = { ...newTask("Hidden", ""), archived: true };
  const rows = [today, overdue, future, undated, closed, hidden];
  const pinned = pinForToday(rows, rows.map(t => t.id), day);
  expect(pinned.map(t => t.pinnedOn)).toEqual([undefined, undefined, day, day, undefined, undefined]);
  expect(pinned[2]).toEqual({ ...future, pinnedOn: day });
  expect(pinned.filter(t => forToday(t, day))).toHaveLength(4);
  expect(pinned.filter(t => forToday(t, "2026-12-30"))).toEqual([today, overdue]);
  expect(forToday({ ...pinned[2]!, done: true }, day)).toBe(true);
  expect(forToday({ ...pinned[2]!, archived: true }, day)).toBe(false);
  expect(pinForToday(pinned, [future.id], null)[2]).toEqual(future);
});

it("does not transfer a daily pin to a duplicate or recurring occurrence", () => {
  const base = { ...newTask("Read", "2026-12-30"), repeat: "daily" as const, pinnedOn: "2026-12-30" };
  expect(duplicateTask(base).pinnedOn).toBeUndefined();
  expect(recurring([base], "2026-12-31")[1]?.pinnedOn).toBeUndefined();
});

it("creates one daily or weekly occurrence per template and scheduled day", () => {
  const day = "2026-03-01";
  const daily = { ...newTask("Daily", day), repeat: "daily" as const, done: true };
  const weekly = { ...newTask("Weekly", day), repeat: "weekly" as const };
  const first = recurring([daily, weekly], "2026-03-08");
  expect(first).toHaveLength(10);
  expect(recurring(first, "2026-03-08")).toEqual(first);
  expect(first.filter((t) => t.done)).toEqual([daily]);
  expect(reorder(first, weekly.id, -1)[0]).toBe(weekly);
});
it("shows a block on both days when it crosses midnight", () => {
  const block = {
    id: "1",
    title: "study",
    from: +new Date("2026-02-01T23:00"),
    to: +new Date("2026-02-02T01:00"),
  };
  expect(blocksOn([block], "2026-02-01")).toHaveLength(1);
  expect(blocksOn([block], "2026-02-02")).toHaveLength(1);
  expect(blocksOn([block], "2026-02-03")).toHaveLength(0);
});
