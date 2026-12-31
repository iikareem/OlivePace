import { switchTask, type Allocation } from "../focus/clock";
import { type Category, type Data, type Task } from "../workspace/model";

export const categoryColors = [
  "#38866f",
  "#5476c4",
  "#b77b33",
  "#9468bf",
  "#bd587d",
  "#288c9e",
  "#bd6143",
  "#798541",
];
export const cleanName = (name: string) => name.trim().replace(/\s+/gu, " ");
export const nameKey = (name: string) => cleanName(name).normalize("NFC").toLowerCase();
export const isFallback = (name: string) => ["", "uncategorized", "من غير تصنيف"].includes(nameKey(name));
export const activeCategories = (data: Data) => (data.categories ?? []).filter((c) => c.status === "active");

export function tasksByCategory(tasks: Task[]) {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = task.categoryId ?? "";
    const rows = groups.get(key) ?? [];
    rows.push(task);
    groups.set(key, rows);
  }
  return groups;
}

export function createCategory(name: string, now: number, index = 0): Category {
  return {
    id: crypto.randomUUID(),
    name: cleanName(name),
    color: categoryColors[index % categoryColors.length]!,
    icon: "folder",
    createdAt: now,
    updatedAt: now,
    status: "active",
  };
}

export function categoryName(data: Data, allocation: Allocation) {
  return data.categories?.find((c) => c.id === allocation.categoryId)?.name ?? allocation.category ?? "";
}

export function assignCategory(category?: Category) {
  return { categoryId: category?.id, category: category?.name ?? "" };
}

// Upgrade each original allocation by its own label, never by the task's current
// category. A blank historical allocation must stay blank after a task moves.
export function migrateCategories(data: Data, now: number): Data {
  const categories = [...(data.categories ?? [])];
  const byName = new Map(categories.filter((c) => c.status !== "removed").map((c) => [nameKey(c.name), c]));
  function upgrade<T extends Allocation>(item: T): T {
    if (item.categoryId || !item.category) return item;
    if (isFallback(item.category)) return { ...item, category: "" };
    const key = nameKey(item.category);
    let category = byName.get(key);
    if (!category) {
      category = createCategory(item.category, now, categories.length);
      categories.push(category);
      byName.set(key, category);
    }
    return { ...item, ...assignCategory(category) };
  }
  function mapChanged<T>(items: T[], fn: (value: T) => T) {
    const next = items.map(fn);
    return next.some((item, i) => item !== items[i]) ? next : items;
  }
  const reactivated = new Set<string>();
  let tasks = mapChanged(data.tasks, (task) => {
    const next = upgrade(task);
    // A legacy client can still use an archived name. Keep that incoming
    // task visible without silently reopening any previously archived work.
    if (
      !next.archived &&
      !task.categoryId &&
      next.categoryId &&
      byName.get(nameKey(next.category))?.status === "archived"
    ) {
      reactivated.add(next.categoryId);
    }
    return next.done && next.completed && next.completedCategoryId === undefined
      ? { ...next, completedCategoryId: next.categoryId ?? null }
      : next;
  });
  if (reactivated.size) {
    categories.forEach((c, i) => {
      if (reactivated.has(c.id))
        categories[i] = { ...c, status: "active", updatedAt: Math.max(now, c.updatedAt) };
    });
    tasks = mapChanged(tasks, (t) =>
      t.archivedBy && reactivated.has(t.archivedBy) ? { ...t, archivedBy: undefined } : t,
    );
  }
  function upgradeSession<T extends Pick<Data["history"][number], "intervals">>(session: T) {
    const intervals = mapChanged(session.intervals, upgrade);
    return intervals === session.intervals ? session : { ...session, intervals };
  }
  let clock = data.clock ? upgradeSession(upgrade(data.clock)) : null;
  if (clock?.phase === "focus" && clock.taskId) {
    const current = tasks.find((task) => task.id === clock!.taskId);
    if (current && clock.categoryId !== current.categoryId) {
      // A text-only client cannot tell us when it changed the task. Keep
      // all elapsed time where it was recorded. Use the new ID going forward.
      clock = switchTask(clock, current.id, now, current.category, current.categoryId);
    }
  }
  const history = mapChanged(data.history, upgradeSession);
  if (tasks === data.tasks && history === data.history && clock === data.clock) return data;
  return {
    ...data,
    categories:
      !reactivated.size && data.categories?.length === categories.length ? data.categories : categories,
    tasks,
    clock,
    history,
  };
}

// Only an actual reassignment starts a new interval. Renaming, reordering or
// editing a title cannot interrupt a timer or count time spent paused.
export function taskChanges(data: Data, tasks: Task[], now: number): Partial<Data> {
  const patch: Partial<Data> = { tasks };
  const clock = data.clock;
  if (clock?.phase === "focus" && clock.taskId) {
    const old = data.tasks.find((t) => t.id === clock.taskId);
    const task = tasks.find((t) => t.id === clock.taskId);
    if (task && old?.categoryId !== task.categoryId) {
      patch.clock = switchTask(clock, task.id, now, task.category, task.categoryId);
    }
  }
  return patch;
}

export function saveCategory(data: Data, draft: Category, now: number): Partial<Data> | null {
  const categories = data.categories ?? [];
  const name = cleanName(draft.name);
  if (
    name.length > 60 ||
    isFallback(name) ||
    categories.some((c) => c.id !== draft.id && c.status !== "removed" && nameKey(c.name) === nameKey(name))
  )
    return null;
  const previous = categories.find((c) => c.id === draft.id);
  if (previous?.status === "removed") return null;
  const category = {
    ...draft,
    name,
    description: draft.description?.trim() || undefined,
    createdAt: previous?.createdAt ?? now,
    updatedAt: Math.max(now, previous?.updatedAt ?? now),
  };
  const patch: Partial<Data> = {
    categories: previous ? categories.map((c) => (c === previous ? category : c)) : [...categories, category],
  };
  if (previous && previous.name !== name) {
    patch.tasks = data.tasks.map((task) =>
      task.categoryId === draft.id ? { ...task, category: name } : task,
    );
    if (data.clock?.categoryId === draft.id) patch.clock = { ...data.clock, category: name };
  }
  return patch;
}

export function moveTasks(data: Data, ids: string[], to: string, now: number): Partial<Data> {
  const destination = activeCategories(data).find((c) => c.id === to);
  if (to && !destination) return {};
  const selected = new Set(ids);
  const tasks = data.tasks.map((task) =>
    selected.has(task.id) && task.categoryId !== destination?.id
      ? { ...task, ...assignCategory(destination), archivedBy: undefined }
      : task,
  );
  return taskChanges(data, tasks, now);
}

export function archiveCategory(data: Data, id: string, archive: boolean, now: number): Partial<Data> {
  const cat = data.categories?.find((c) => c.id === id);
  if (!cat || cat.status !== (archive ? "active" : "archived")) return {};
  const tasks = data.tasks.map((task) => {
    if (task.categoryId !== id) return task;
    if (archive && !task.archived) return { ...task, archived: true, archivedBy: id };
    if (!archive && task.archivedBy === id) return { ...task, archived: false, archivedBy: undefined };
    return task;
  });
  const patch: Partial<Data> = {
    categories: data.categories!.map((c) =>
      c === cat
        ? { ...c, status: archive ? "archived" : "active", updatedAt: Math.max(c.updatedAt, now) }
        : c,
    ),
    tasks,
  };
  if (
    archive &&
    data.selected &&
    data.clock?.taskId !== data.selected &&
    tasks.some((t) => t.id === data.selected && t.archived)
  )
    patch.selected = null;
  return patch;
}

export function removeCategory(data: Data, id: string, to: string, now: number): Partial<Data> {
  const cat = data.categories?.find((c) => c.id === id && c.status !== "removed");
  if (!cat || to === id || (to && !activeCategories(data).some((c) => c.id === to))) return {};
  const ids = data.tasks.filter((t) => t.categoryId === id).map((t) => t.id);
  return {
    ...moveTasks(data, ids, to, now),
    categories: data.categories!.map((c) =>
      c === cat ? { ...c, status: "removed", updatedAt: Math.max(c.updatedAt, now) } : c,
    ),
  };
}

function move<T extends { id: string }>(rows: T[], id: string, target: string) {
  const from = rows.findIndex((row) => row.id === id);
  const to = rows.findIndex((row) => row.id === target);
  if (from === -1 || to === -1 || from === to) return rows;
  const next = rows.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function moveCategory(data: Data, id: string, target: string, now: number): Partial<Data> {
  const categories = move(data.categories ?? [], id, target);
  return {
    categories: categories.map((c) => (c.id === id ? { ...c, updatedAt: Math.max(now, c.updatedAt) } : c)),
  };
}

export function reorderTasks(data: Data, visible: Task[], id: string, target: string): Partial<Data> {
  const ordered = move(visible, id, target);
  const ids = new Set(visible.map((t) => t.id));
  let index = 0;
  return { tasks: data.tasks.map((task) => (ids.has(task.id) ? ordered[index++]! : task)) };
}

export function toggleDone(data: Data, id: string, day: string): Partial<Data> {
  return {
    tasks: data.tasks.map((task) =>
      task.id !== id || task.archived
        ? task
        : {
            ...task,
            done: !task.done,
            completed: task.done ? undefined : day,
            completedCategoryId: task.done ? undefined : (task.categoryId ?? null),
          },
    ),
  };
}

// Soft removal retains links, completed work, calendar references, and the
// occurrence key that stops a removed recurring task from regenerating.
export function taskState(data: Data, id: string, state: "archive" | "restore" | "remove"): Partial<Data> {
  const task = data.tasks.find((t) => t.id === id);
  if (!task) return {};
  const restore = state === "restore";
  const category = data.categories?.find((c) => c.id === task.categoryId);
  if (restore && category && category.status !== "active") return {};
  const patch: Partial<Data> = {
    tasks: data.tasks.map((t) =>
      t === task
        ? {
            ...t,
            archived: !restore,
            removed: state === "remove" || undefined,
            archivedBy: undefined,
          }
        : t,
    ),
  };
  if (!restore && data.selected === id && data.clock?.taskId !== id) patch.selected = null;
  return patch;
}

export function duplicateTask(task: Task): Task {
  return {
    ...task,
    pinnedOn: undefined,
    id: crypto.randomUUID(),
    done: false,
    queued: false,
    completed: undefined,
    completedCategoryId: undefined,
    template: undefined,
    occurrence: undefined,
    archived: false,
    archivedBy: undefined,
    removed: undefined,
  };
}

export function resolveTaskCategory(
  data: Data,
  label: string,
  now: number,
  style?: Pick<Category, "color" | "icon">,
): { category?: Category; patch: Partial<Data> } | null {
  if (isFallback(label)) return { patch: {} };
  const existing = data.categories?.find((c) => c.status !== "removed" && nameKey(c.name) === nameKey(label));
  if (existing) return existing.status === "active" ? { category: existing, patch: {} } : null;
  const category = { ...createCategory(label, now, data.categories?.length), ...style };
  const patch = saveCategory(data, category, now);
  return patch && { category, patch };
}

export function undoPlan(
  data: Data,
  previous: Pick<Data, "tasks" | "categories"> & { clearedSelection?: string },
  now: number,
): Partial<Data> {
  const current = new Map(data.categories?.map((c) => [c.id, c]));
  return {
    ...taskChanges(data, previous.tasks, now),
    ...(!data.clock && !data.selected && previous.clearedSelection ? { selected: previous.clearedSelection } : {}),
    categories: previous.categories?.map((c) =>
      current.get(c.id)?.status === c.status ? c : { ...c, updatedAt: Math.max(now, c.updatedAt) },
    ),
  };
}
