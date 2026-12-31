import { dayStart, shiftDay, type Task, type Block } from "../workspace/model";

export function forToday(task: Task, day: string) {
  return !task.archived && (task.pinnedOn === day || task.date === day ||
    (!task.done && !!task.date && task.date < day));
}

export function pinForToday(tasks: Task[], ids: string[], day: string | null) {
  const chosen = new Set(ids);
  return tasks.map(task => {
    if (!chosen.has(task.id) || task.archived) return task;
    if (day && (task.done || forToday(task, day))) return task;
    return { ...task, pinnedOn: day ?? undefined };
  });
}

export function recurring(tasks: Task[], through: string) {
  const known = new Set(tasks.map((t) => t.template + "/" + t.occurrence));
  const added: Task[] = [];
  for (const base of tasks) {
    if (!base.repeat || base.archived || base.template || !base.date) continue;
    const step = base.repeat === "daily" ? 1 : 7;
    for (let date = shiftDay(base.date, step); date <= through; date = shiftDay(date, step)) {
      if (known.has(base.id + "/" + date)) continue;
      added.push({
        ...base,
        id: crypto.randomUUID(),
        date,
        template: base.id,
        occurrence: date,
        pinnedOn: undefined,
        repeat: undefined,
        done: false,
        completed: undefined,
        completedCategoryId: undefined,
        queued: false,
      });
    }
  }
  return added.length ? tasks.concat(added) : tasks;
}

export function reorder<T extends { id: string }>(items: T[], id: string, step: 1 | -1) {
  const result = items.slice();
  const index = result.findIndex((i) => i.id === id);
  if (index < 0 || !result[index + step]) return items;
  result.splice(index + step, 0, ...result.splice(index, 1));
  return result;
}

export function blocksOn(blocks: Block[], day: string) {
  return blocks
    .filter((b) => b.from < dayStart(shiftDay(day, 1)) && b.to > dayStart(day))
    .sort((a, b) => a.from - b.from);
}
