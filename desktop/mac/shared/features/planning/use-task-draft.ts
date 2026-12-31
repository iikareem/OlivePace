import { useState } from "react";
import { minute, totalTime } from "../focus/clock";
import { currentTime } from "../sync/clock-source";
import { useDraft } from "../workspace/use-draft";
import { allIntervals, localDay, nameOf, type Data, type Screen, type Task } from "../workspace/model";
import { activeCategories, assignCategory, nameKey, resolveTaskCategory, taskChanges, taskState } from "./categories";
import { recurring } from "./planning";

// "category" is a name, which may not exist yet. "links" are goals and habits together.
export type TaskFields = Pick<Task, "date" | "minutes" | "priority" | "category" | "repeat" | "parent"> & {
  title: string;
  dueTime: string;
  queued: boolean;
  links: string[];
};
export type TaskProblem = "name" | "date" | "category";

export function useTaskDraft(screen: Screen, task: Task, idea?: string) {
  const { data, t, locale, now } = screen;
  const { existing, merge, canRemove, conflict } = useDraft(task, data.tasks, t);
  const [fields, setFields] = useState<TaskFields>(() => ({
    title: nameOf(task, locale), date: task.date, dueTime: task.dueTime ?? "", minutes: task.minutes, priority: task.priority,
    category: task.category, repeat: task.repeat, parent: task.parent, queued: !!task.queued,
    links: [...(task.goals ?? []), ...(task.habits ?? [])],
  }));
  const [problem, setProblem] = useState<TaskProblem | null>(null);
  const [initialCategories] = useState(data.categories);
  const named = (list: Data["categories"]) => list?.find((c) => c.status === "active" && nameKey(c.name) === nameKey(fields.category));
  return {
    fields, problem, existing, conflict,
    category: named(activeCategories(data)),
    // A task with subtasks cannot become one itself.
    parents: data.tasks.some((item) => item.parent === task.id) ? []
      : data.tasks.filter((item) => !item.parent && item.id !== task.id && (!item.archived || item.id === task.parent)),
    focused: Math.floor(totalTime(allIntervals(data, now).filter((span) => span.taskId === task.id)) / minute),
    set: (change: Partial<TaskFields>) => {
      setFields((before) => ({ ...before, ...change }));
      setProblem(null);
    },
    save: (): Partial<Data> | null => {
      const title = fields.title.trim();
      const refuse = (reason: TaskProblem) => { setProblem(reason); return null; };
      if (!title) return refuse("name");
      if (fields.repeat && !fields.date) return refuse("date");
      const at = currentTime();
      const originally = named(initialCategories);
      const choice = resolveTaskCategory(data, fields.category, at);
      if (!choice || (originally && originally.id !== choice.category?.id)) return refuse("category");
      // An absent list and an empty one mean the same, so an untouched form changes nothing.
      const linked = (rows: { id: string }[], before?: string[]) => {
        const ids = fields.links.filter((id) => rows.some((row) => row.id === id));
        return ids.length || before ? ids : undefined;
      };
      const changed = merge({
        ...task,
        ...(title !== nameOf(task, locale) ? { title, ar: undefined } : {}),
        date: fields.date,
        dueTime: fields.dueTime || undefined,
        minutes: fields.minutes,
        priority: fields.priority,
        ...assignCategory(choice.category),
        repeat: fields.repeat,
        parent: fields.parent,
        queued: fields.queued || (task.queued === undefined ? undefined : false),
        habits: linked(data.habits, task.habits),
        goals: linked(data.goals, task.goals),
      });
      if (!changed) return null;
      const tasks = existing ? data.tasks.map((item) => (item.id === task.id ? changed : item)) : [changed, ...data.tasks];
      return {
        ...choice.patch,
        ...taskChanges(data, recurring(tasks, localDay(at)), at),
        ...(idea ? { inbox: data.inbox.filter((item) => item.id !== idea) } : {}),
      };
    },
    archive: () => canRemove() ? taskState(data, task.id, "archive") : null,
  };
}
