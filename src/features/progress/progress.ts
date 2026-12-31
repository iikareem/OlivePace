import type { Locale } from "@/lib/preferences";
import { shiftDay, type Habit, type HabitSchedule, type Task } from "../workspace/model";

export function weekFor(day: string, locale: Locale) {
  const weekday = new Date(day + "T12:00").getDay();
  const offset = (weekday + (locale === "ar-EG" ? 1 : 0)) % 7;
  return Array.from({ length: 7 }, (_, i) => shiftDay(day, i - offset));
}

const ordinal = (day: string) => Date.parse(day + "T00:00Z") / 86_400_000;
const weekday = (day: string) => new Date(day + "T12:00").getDay();

function slots(start: number, length: number, days: number[]) {
  const extra = length % 7;
  return Math.floor(length / 7) * days.length +
    days.filter(d => (d + 7 - start) % 7 < extra).length;
}

// Accept e.g. five Mondays, then reduce only the months containing four.
export function targetLimit(period: HabitSchedule["period"], days: number[], every?: number) {
  if (!period || period === "week") return days.length;
  const length = period === "month" ? 31 : every ?? 0;
  return Math.max(...Array.from({ length: 7 }, (_, i) => slots(i, length, days)));
}

function ruleFor(habit: Habit, day: string): { rule: HabitSchedule; start: string; end?: string } {
  let start = habit.since;
  for (const rule of habit.previous ?? []) {
    if (day < rule.until) return { rule, start, end: rule.until };
    start = rule.until;
  }
  return { rule: habit, start };
}

function scheduleFields(rule: HabitSchedule): HabitSchedule {
  return { days: rule.days, target: rule.target, period: rule.period, every: rule.every };
}

export function changeSchedule(habit: Habit, next: HabitSchedule, day: string): Habit {
  if (habit.target === next.target && (habit.period ?? "week") === (next.period ?? "week") &&
    habit.every === next.every && habit.days.length === next.days.length &&
    next.days.every(d => habit.days.includes(d))) return habit;
  const previous = [...(habit.previous ?? [])];
  const start = previous.at(-1)?.until ?? habit.since;
  if (day > start) previous.push({ ...scheduleFields(habit), until: day });
  return { ...habit, ...scheduleFields(next), previous: previous.length ? previous : undefined };
}

export function habitPeriod(habit: Habit, day: string, locale: Locale) {
  const { rule, start, end } = ruleFor(habit, day);
  const period = rule.period ?? "week";
  let first: string, length: number;
  if (period === "month") {
    first = day.slice(0, 7) + "-01";
    length = new Date(+day.slice(0, 4), +day.slice(5, 7), 0).getDate();
  } else if (period === "custom") {
    length = rule.every!;
    const offset = ordinal(day) - ordinal(start);
    first = shiftDay(day, -((offset % length + length) % length));
  } else {
    first = weekFor(day, locale)[0]!;
    length = 7;
  }
  const until = shiftDay(first, length);
  // Changing a rule truncates its date range, never its original bonus threshold.
  const target = Math.min(rule.target, slots(weekday(first), length, rule.days));
  return {
    period, target, requested: rule.target, every: rule.every,
    // Only a later schedule change splits a calendar bucket. The original
    // calendar boundary is also the key of previously earned weekly bonuses.
    first: start > habit.since && start > first ? start : first,
    until: end && end < until ? end : until,
  };
}

export function scheduled(habit: Habit, day: string) {
  return (
    !habit.archived &&
    day >= habit.since &&
    !habit.rest.includes(day) &&
    ruleFor(habit, day).rule.days.includes(weekday(day))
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
