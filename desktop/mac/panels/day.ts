import { toggleDone } from "@/features/planning/categories";
import { forToday } from "@/features/planning/planning";
import { scheduled } from "@/features/progress/progress";
import { habitDone, localDay, nameOf, type Data } from "@/features/workspace/model";
import type { Locale } from "@/lib/preferences";
import { numerals, timeText, words } from "../text";

export type DayCheck = { kind: "task" | "habit"; id: string; day: string; done: boolean };

export function panelDay(data: Data, now: number, locale: Locale, retained: ReadonlySet<string> = new Set()) {
  const date = localDay(now);
  const t = words(locale);
  const rows = data.tasks.filter(task => !task.archived && !task.removed && (forToday(task, date) ||
    task.id === data.selected || retained.has(task.id)));
  const visible = rows.filter(task => !task.done || retained.has(task.id));
  const rank = (task: typeof rows[number]) => task.id === data.selected ? 0 : task.date && task.date < date ? 1 : 2;
  const tasks = visible.sort((a, b) => rank(a) - rank(b)).slice(0, 4).map(task => ({
    id: task.id, title: nameOf(task, locale).slice(0, 240), done: task.done,
    color: data.categories?.find(c => c.id === task.categoryId)?.color,
    detail: task.dueTime && task.id !== data.selected ? timeText(task.dueTime, locale) :
      task.minutes ? numerals(t(`${task.minutes} min`, `${task.minutes} د`), locale) : "",
  }));
  const habits = data.habits.filter(h => scheduled(h, date)).slice(0, 7).map((h, i) => ({
    id: h.id, title: nameOf(h, locale).slice(0, 240), icon: i % 3, done: habitDone(data, h, date),
    linked: habitDone(data, h, date) && !h.checks.includes(date),
  }));
  const block = data.blocks.filter(b => b.to > now && (b.from <= now || localDay(b.from) === date)).sort((a, b) => a.from - b.from)[0];
  const next = block && { title: nameOf(block, locale).slice(0, 240), from: block.from, to: block.to };
  return { date, done: rows.filter(t => t.done).length, total: rows.length, more: visible.length - tasks.length, tasks, habits, next };
}
export type PanelDay = ReturnType<typeof panelDay>;

export function checkDay(data: Data, check: DayCheck, now: number) {
  if (check.day !== localDay(now)) return;
  if (check.kind === "task") {
    const task = data.tasks.find(t => t.id === check.id && !t.removed && !t.archived);
    if (task && task.done !== check.done) return toggleDone(data, task.id, check.day);
  } else {
    const habit = data.habits.find(h => h.id === check.id && scheduled(h, check.day));
    if (!habit || habitDone(data, habit, check.day) === check.done || (!check.done && !habit.checks.includes(check.day))) return;
    return { habits: data.habits.map(h => h !== habit ? h : { ...h, checks: check.done ? [...h.checks, check.day] : h.checks.filter(d => d !== check.day) }) };
  }
}
