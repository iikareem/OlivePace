import { expect, it } from "vitest";
import { newTask } from "../workspace/model";
import { recurring, reorder, blocksOn } from "./planning";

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
