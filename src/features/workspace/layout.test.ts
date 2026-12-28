import { expect, it } from "vitest";
import { dashboardColumns, defaultLayout } from "./layout";

it("restores two independent Classic stacks regardless of how a default is stored", () => {
  for (const choice of [undefined, structuredClone(defaultLayout)]) {
    const columns = dashboardColumns(choice, false);
    expect(columns.map((c) => c.widgets.map((w) => w.id)))
      .toEqual([["timer", "daily"], ["tasks", "habits"]]);
  }
});

it("keeps custom grid slots, width, hidden widgets and the phone order", () => {
  const layout = structuredClone(defaultLayout);
  const last = layout.pop()!;
  last.hidden = false;
  layout.unshift(last);
  layout[3]!.large = true;
  layout[4]!.hidden = true;
  const before = structuredClone(layout);
  const desktop = dashboardColumns(layout, false);
  expect(desktop.map((c) => c.widgets.map((w) => w.id))).toEqual([["goals", "daily"], ["timer"], ["tasks"]]);
  expect(desktop[2]!.wide).toBe(true);
  expect(dashboardColumns(layout, true)[0]!.widgets.map((w) => w.id)).toEqual(["goals", "timer", "daily", "tasks"]);
  expect(layout).toEqual(before);
});
