import { expect, it } from "vitest";
import { dataSchema } from "@/features/data/schema";
import { taskState } from "@/features/planning/categories";
import { fixture, FIXTURE_NOW as now } from "./design/fixture";
import { manyPatch, toPatch } from "./smart/entry";
import { parse, type Kind } from "./smart/parse";
import { canUndo, remember, undo } from "./undo";

const data = fixture("en");
function added(kind: Kind, text: string) {
  const parsed = parse(text, { kind, now, weekLocale: "en", categories: data.categories! });
  const patch = kind === "task" ? manyPatch([parsed], {}, data, now) : toPatch(kind, parsed, {}, data, now);
  if ("error" in patch) throw new Error(patch.error);
  return patch;
}

it.each([["task", "Quotes #Research"], ["idea", "Later"], ["habit", "Stretch"], ["goal", "Publish"], ["block", "Read 3-4pm"], ["session", "Emails 7am 30m"]] as const)(
  "takes back an added %s", (kind, text) => {
    const patch = added(kind, text);
    const next = { ...data, ...patch };
    const memory = remember(data, patch);
    expect(canUndo(memory, next)).toBe(true);
    const back = { ...next, ...undo(memory, next, now) };
    expect(back).toEqual(data);
    expect(dataSchema.safeParse(back).success).toBe(true);
  });

it("is withdrawn once the same list changes again", () => {
  const patch = added("task", "Quotes");
  const next = { ...data, ...patch };
  expect(canUndo(remember(data, patch), { ...next, tasks: next.tasks.slice(1) })).toBe(false);
  expect(canUndo(remember(data, patch), { ...next, daily: 30 })).toBe(true);
});

it("selects an archived task again", () => {
  const idle = { ...data, clock: null };
  const patch = taskState(idle, "intro", "archive");
  const next = { ...idle, ...patch };
  expect(next.selected).toBeNull();
  expect({ ...next, ...undo(remember(idle, patch), next, now) }).toEqual(idle);
});

it("never restores an old timer", () => {
  const patch = { tasks: data.tasks.slice(1), clock: null };
  expect(undo(remember(data, patch), { ...data, ...patch }, now)).not.toHaveProperty("clock");
});
