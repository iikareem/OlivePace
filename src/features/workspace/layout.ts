import { equivalent } from "./changes";
import type { Widget } from "./model";

export const defaultLayout: Widget[] = (["timer", "daily", "tasks", "habits", "goals"] as const)
  .map((id) => ({ id, hidden: id === "goals", large: false }));

export type Column = { widgets: Widget[]; wide?: boolean };

// Keep the original column-first dashboard when the default is restored.
// Custom layouts use their saved grid slots. A wide card starts its own row.
export function dashboardColumns(layout: Widget[] | undefined, phone: boolean): Column[] {
  const visible = (layout ?? defaultLayout).filter((widget) => !widget.hidden);
  if (phone) return [{ widgets: visible }];
  if (!layout || equivalent(layout, defaultLayout)) {
    return [{ widgets: visible.slice(0, 2) }, { widgets: visible.slice(2) }];
  }
  const result: Column[] = [];
  let row: Column[] = [];
  for (const widget of visible) {
    if (widget.large) {
      result.push({ widgets: [widget], wide: true });
      row = [];
      continue;
    }
    if (!row.length) {
      row = [{ widgets: [] }, { widgets: [] }];
      result.push(...row);
    }
    const column = row[0]!.widgets.length > row[1]!.widgets.length ? row[1]! : row[0]!;
    column.widgets.push(widget);
  }
  return result.filter((section) => section.widgets.length);
}
