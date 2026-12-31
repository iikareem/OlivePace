import { undoPlan } from "@/features/planning/categories";
import { equivalent } from "@/features/workspace/changes";
import type { Data } from "@/features/workspace/model";

export type Memory = { before: Partial<Data>; after: Partial<Data> };
const kept = ["tasks", "categories", "habits", "goals", "blocks", "inbox", "history"] as const;

export function remember(data: Data, patch: Partial<Data>): Memory {
  const before: Partial<Data> = {};
  for (const key of Object.keys(patch) as (keyof Data)[]) Object.assign(before, { [key]: data[key] });
  return { before, after: patch };
}

// Offered only while nothing it would restore has changed since.
export function canUndo({ after }: Memory, data: Data) {
  return kept.every((key) => !(key in after) || equivalent(after[key], data[key]));
}

export function undo({ before, after }: Memory, data: Data, now: number): Partial<Data> {
  const patch: Partial<Data> = {};
  for (const key of kept) if (key in before) Object.assign(patch, { [key]: before[key] });
  if (!before.tasks && !before.categories) return patch;
  const clearedSelection = after.selected === null ? before.selected ?? undefined : undefined;
  return {
    ...patch,
    ...undoPlan(data, { tasks: before.tasks ?? data.tasks, categories: before.categories ?? data.categories, clearedSelection }, now),
  };
}
