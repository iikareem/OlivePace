import { minute } from "../focus/clock";
import { type Data, type InsightGroup } from "../workspace/model";
import { categoryKey, summarize, type Scope } from "./metrics";

export type Metric = "ms" | "completed" | "primary";
export type BreakdownRow = {
  id: string;
  ms: number;
  share: number;
  completed: number;
  remaining: number;
  estimate: number;
  sessions: number;
  average: number;
  primary: number;
  primaryIds: Set<string>;
};
export type NumericColumn = Exclude<keyof BreakdownRow, "id" | "primaryIds">;
export type Direction = "asc" | "desc";

export const metricAllowed = (group: InsightGroup, metric: Metric) =>
  group !== "activities" || metric !== "completed";

export function sortRows<T extends BreakdownRow>(rows: T[], key: NumericColumn, direction: Direction) {
  return rows.slice().sort((a, b) => (direction === "asc" ? a[key] - b[key] : b[key] - a[key]));
}

export function filterRow(scope: Scope, group: InsightGroup, row: BreakdownRow, metric: Metric): Scope {
  const selected =
    group === "categories"
      ? { categories: [row.id] }
      : group === "activities"
        ? { activity: row.id }
        : { taskId: row.id };
  return { ...scope, ...selected, ...(metric === "primary" ? { ids: row.primaryIds } : {}) };
}

export function breakdown(
  data: Pick<Data, "tasks" | "history">,
  from: string,
  until: string,
  group: InsightGroup,
  scope: Scope,
) {
  const metrics = summarize(data.history, from, until, scope);
  const rows = new Map<string, BreakdownRow>();
  function rowFor(id: string) {
    let row = rows.get(id);
    if (!row) {
      const bucket = metrics[group].get(id);
      const ms = bucket?.ms ?? 0;
      const sessions = bucket?.ids.size ?? 0;
      row = {
        id,
        ms,
        sessions,
        share: metrics.total ? ms / metrics.total : 0,
        average: sessions ? ms / sessions : 0,
        primary: 0,
        primaryIds: new Set(),
        estimate: 0,
        completed: 0,
        remaining: 0,
      };
      rows.set(id, row);
    }
    return row;
  }

  // A split session can contribute time to several rows. For an additive
  // session chart, credit it to the largest contribution in the filtered
  // interval. Equal contributions use the first one in chronological order.
  for (const entry of metrics.entries) {
    const weights = new Map<string, number>();
    for (const span of metrics.portions.get(entry.id)!) {
      const id =
        group === "categories"
          ? categoryKey(span)
          : group === "activities"
            ? (entry.activity ?? "")
            : (span.taskId ?? "");
      weights.set(id, (weights.get(id) ?? 0) + span.to - span.from);
      rowFor(id);
    }
    let winner = "",
      best = -1;
    for (const [id, weight] of weights) {
      if (weight > best) {
        best = weight;
        winner = id;
      }
    }
    const row = rowFor(winner);
    row.primaryIds.add(entry.id);
    row.primary = row.primaryIds.size;
  }

  // Activity is recorded on a session, never on a task completion. Don't
  // infer completed work, open work or estimates by activity.
  if (group !== "activities" && scope.activity === undefined) {
    const selected = scope.categories?.length ? new Set(scope.categories) : null;
    for (const task of data.tasks) {
      if (scope.taskId !== undefined && task.id !== scope.taskId) continue;
      const category =
        task.done && task.completedCategoryId !== undefined
          ? (task.completedCategoryId ?? "")
          : categoryKey(task);
      if (selected && !selected.has(category)) continue;
      const completed = task.done && !!task.completed && task.completed >= from && task.completed < until;
      const open = !task.done && !task.archived;
      const planned = !task.archived && task.date >= from && task.date < until;
      const contributed = metrics.tasks.has(task.id);
      if (!completed && !open && !contributed && !planned) continue;
      const row = rowFor(group === "categories" ? category : task.id);
      if (completed) row.completed++;
      if (open) row.remaining++;
      if (completed || contributed || planned) row.estimate += task.minutes * minute;
    }
  }
  return { metrics, rows: [...rows.values()] };
}
