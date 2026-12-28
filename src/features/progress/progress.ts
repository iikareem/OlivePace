import type { Locale } from "@/lib/preferences";
import { shiftDay, type Habit, type Task } from "../workspace/model";

export function weekFor(day: string, locale: Locale) {
  const weekday = new Date(day + "T12:00").getDay();
  const offset = (weekday + (locale === "ar-EG" ? 1 : 0)) % 7;
  return Array.from({ length: 7 }, (_, i) => shiftDay(day, i - offset));
}

export function scheduled(habit: Habit, day: string) {
  return (
    !habit.archived &&
    day >= habit.since &&
    !habit.rest.includes(day) &&
    habit.days.includes(new Date(day + "T12:00").getDay())
  );
}

export function linkTasks(
  tasks: Task[],
  key: "habits" | "goals",
  id: string,
  chosen: FormDataEntryValue[],
  original: Task[] = tasks,
) {
  const initial = new Set(original.filter((task) => task[key]?.includes(id)).map((task) => task.id));
  const selection = new Set(chosen);
  return tasks.map((task) => {
    if (task.archived || selection.has(task.id) === initial.has(task.id)) return task;
    const links = (task[key] ?? []).filter((link) => link !== id);
    if (chosen.includes(task.id)) links.push(id);
    return { ...task, [key]: links };
  });
}
