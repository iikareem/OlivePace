import { migrateCategories, nameKey } from "../planning/categories";
import { dataSchema } from "../data/schema";
import type { Category, Data, Entry } from "../workspace/model";
import type { Allocation } from "../focus/clock";
import type { Pending, Stored } from "./state";

// A v2 cache may have opened offline after the database independently assigned
// IDs to the same labels. Only translate when the server revision still matches.
// Restore operations explicitly replace the catalog and keep the backup's IDs.
export function upgradeLegacyQueue(cache: Stored, base: Data, now: number): Stored | null {
  const ids = new Map<string, string>();
  const queue: Pending[] = [];
  let local = cache.base;
  let current = base;
  const mapped = (id: string) => ids.get(id) ?? id;
  for (const op of cache.queue) {
    const patch = { ...op.patch };
    if (op.replace) {
      ids.clear();
      current = local = patch as Data;
      queue.push(op);
      continue;
    }
    if (patch.categories) {
      const remote = current.categories ?? [];
      const originals = new Map(local.categories?.map((c) => [c.id, c]));
      const existing = new Map(remote.map((c) => [c.id, c]));
      const names = new Map(remote.filter((c) => c.status !== "removed").map((c) => [nameKey(c.name), c]));
      const translated = patch.categories.map((c): Category => {
        const prior = originals.get(c.id);
        const target = existing.get(mapped(c.id)) ?? (!prior && names.get(nameKey(c.name)));
        if (!target) return c;
        ids.set(c.id, target.id);
        if (!prior) return target;
        // Preserve server-only styling and metadata that a v2 client could
        // not see. Apply only explicit edits made after local adoption.
        return {
          ...target,
          name: c.name === prior.name ? target.name : c.name,
          color: c.color === prior.color ? target.color : c.color,
          icon: c.icon === prior.icon ? target.icon : c.icon,
          description: c.description === prior.description ? target.description : c.description,
          status: c.status === prior.status ? target.status : c.status,
          updatedAt: Math.max(target.updatedAt, c.updatedAt),
        };
      });
      const known = new Map(translated.map((c) => [c.id, c]));
      if (known.size !== translated.length) return null;
      const reordered = local.categories?.some((c, i) => c.id !== op.patch.categories?.[i]?.id);
      patch.categories = reordered
        ? [...translated, ...remote.filter((c) => !known.has(c.id))]
        : [...remote.map((c) => known.get(c.id) ?? c), ...translated.filter((c) => !existing.has(c.id))];
    }
    if (patch.tasks) {
      const before = new Map(current.tasks.map((t) => [t.id, t]));
      const catalog = new Map((patch.categories ?? current.categories)?.map((c) => [c.id, c.name]));
      patch.tasks = patch.tasks.map((task) => {
        const prior = before.get(task.id);
        const categoryId = task.categoryId && mapped(task.categoryId);
        const completedCategoryId =
          task.done &&
          prior?.done &&
          prior.completed === task.completed &&
          prior.completedCategoryId !== undefined
            ? prior.completedCategoryId
            : task.completedCategoryId && mapped(task.completedCategoryId);
        return {
          ...task,
          categoryId,
          completedCategoryId,
          category: categoryId ? (catalog.get(categoryId) ?? task.category) : task.category,
          removed: task.removed ?? (task.archived ? prior?.removed : undefined),
          archivedBy: task.archivedBy
            ? mapped(task.archivedBy)
            : task.archived && prior?.categoryId === categoryId
              ? prior?.archivedBy
              : undefined,
        };
      });
    }
    function remapLinks<T extends { categoryIds?: string[] }>(item: T): T {
      return item.categoryIds ? { ...item, categoryIds: [...new Set(item.categoryIds.map(mapped))] } : item;
    }
    if (patch.habits) patch.habits = patch.habits.map(remapLinks);
    if (patch.goals) patch.goals = patch.goals.map(remapLinks);
    if (patch.history || patch.clock) {
      const previous = new Map(
        [...current.history, ...(current.clock ? [current.clock] : [])].map((e) => [e.id, e]),
      );
      function translate<T extends Pick<Entry, "id" | "intervals"> & Allocation>(entry: T): T {
        const old = new Map(previous.get(entry.id)?.intervals.map((i) => [i.from, i]));
        return {
          ...entry,
          ...(entry.categoryId && { categoryId: mapped(entry.categoryId) }),
          intervals: entry.intervals.map((i) => {
            const prior = old.get(i.from);
            // A v2 note edit has no category IDs. Prefer the server snapshot
            // when task, timestamp and label are unchanged, even after rename.
            if (
              prior?.categoryId &&
              prior.taskId === i.taskId &&
              prior.category === i.category &&
              !local.categories
            )
              return { ...i, categoryId: prior.categoryId };
            return i.categoryId ? { ...i, categoryId: mapped(i.categoryId) } : i;
          }),
        };
      }
      if (patch.history) patch.history = patch.history.map(translate);
      if (patch.clock) patch.clock = translate(patch.clock);
    }
    const draft = { ...current, ...patch };
    current = migrateCategories(draft, now);
    if (!dataSchema.safeParse(current).success) return null;
    if (current.tasks !== draft.tasks) patch.tasks = current.tasks;
    if (current.categories !== draft.categories) patch.categories = current.categories;
    if (current.history !== draft.history) patch.history = current.history;
    if (current.clock !== draft.clock) patch.clock = current.clock;
    queue.push({ ...op, patch });
    local = { ...local, ...op.patch };
  }
  return { ...cache, format: 3, base, queue };
}
