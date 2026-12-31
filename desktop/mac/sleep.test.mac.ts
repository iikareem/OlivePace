import { expect, it } from "vitest";
import { canSleep, type Rest } from "./sleep";

const rest: Rest = { hidden: true, companion: false, clock: false, sync: "synced", pending: false, sheet: false, draft: false, saveMemory: true };

it("sleeps when the window is closed and nothing is left to do", () => {
  expect(canSleep(rest)).toBe(true);
});

it("stays awake when any one thing is different", () => {
  const busy: Partial<Rest>[] = [
    { hidden: false }, { companion: true }, { clock: true }, { pending: true }, { sheet: true }, { draft: true }, { saveMemory: false },
    ...(["loading", "syncing", "offline", "migration", "error", "expired", "conflict", "storage", "invalid", "rejected"] as const).map((sync) => ({ sync })),
  ];
  for (const change of busy) expect([change, canSleep({ ...rest, ...change })]).toEqual([change, false]);
  // Every part of the state is covered above.
  expect(new Set(busy.flatMap(Object.keys))).toEqual(new Set(Object.keys(rest)));
});
