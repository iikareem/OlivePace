import { migrateCategories, nameKey } from "../planning/categories";
import { dataSchema } from "../data/schema";
import { equivalent } from "../workspace/changes";
import { savedHabitSources, type Category, type Data, type Entry, type Habit } from "../workspace/model";
import type { Allocation } from "../focus/clock";
import { cacheFormat, type Pending, type Stored } from "./state";

function schedule({ days, target, period, previous, every }: Habit) {
  return { days, target, period, previous, every };
}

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
      const originals = new Map(local.tasks.map(t => [t.id, t]));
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
          pinnedOn: prior && task.pinnedOn === originals.get(task.id)?.pinnedOn ? prior.pinnedOn : task.pinnedOn,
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
    // v3 only saw a weekly projection. A checkbox, title edit or milestone
    // must leave hidden category links and the full schedule intact.
    function remapLinks<T extends { categoryIds?: string[] }>(item: T, original?: T, prior?: T): T {
      if (prior && equivalent(original?.categoryIds, item.categoryIds)) {
        return { ...item, categoryIds: prior.categoryIds };
      }
      return item.categoryIds ? { ...item, categoryIds: [...new Set(item.categoryIds.map(mapped))] } : item;
    }
    if (patch.habits) {
      const before = new Map(current.habits.map(h => [h.id, h]));
      const originals = new Map(local.habits.map(h => [h.id, h]));
      const habits: Habit[] = [];
      for (const h of patch.habits) {
        const original = originals.get(h.id);
        const prior = before.get(h.id);
        let changed = remapLinks(h, original, prior);
        if (original && prior && !equivalent(schedule(original), schedule(prior))) {
          // Editing a projected weekly target cannot safely replace a monthly
          // or custom rule. Keep both drafts for conflict resolution.
          if (!equivalent(schedule(original), schedule(h))) return null;
          changed = { ...changed, ...schedule(prior) };
        }
        habits.push(changed);
      }
      patch.habits = habits;
    }
    if (patch.goals) {
      const before = new Map(current.goals.map(g => [g.id, g]));
      const originals = new Map(local.goals.map(g => [g.id, g]));
      patch.goals = patch.goals.map(g => remapLinks(g, originals.get(g.id), before.get(g.id)));
    }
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
    const priorHistory = current.history;
    current = migrateCategories(draft, now);
    if (patch.history) {
      // An older client could only credit direct links. Complete the snapshot
      // once using the assignments at this operation, after ID translation.
      const saved = new Map(priorHistory.map(s => [s.id, s]));
      const history = current.history.map(entry => {
        const prior = saved.get(entry.id);
        const credit = savedHabitSources(current, entry.intervals, prior);
        const habitIds = prior ? credit : [...new Set([...(entry.habitIds ?? []), ...(credit ?? [])])];
        return equivalent(habitIds, entry.habitIds) ? entry : { ...entry, habitIds };
      });
      current = { ...current, history };
    }
    if (!dataSchema.safeParse(current).success) return null;
    if (current.tasks !== draft.tasks) patch.tasks = current.tasks;
    if (current.categories !== draft.categories) patch.categories = current.categories;
    if (current.history !== draft.history) patch.history = current.history;
    if (current.clock !== draft.clock) patch.clock = current.clock;
    queue.push({ ...op, patch });
    local = { ...local, ...op.patch };
  }
  return { ...cache, format: cacheFormat, base, queue };
}
