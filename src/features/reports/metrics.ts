import type { Locale } from "@/lib/preferences";
import { weekFor } from "../progress/progress";
import { dayStart, localDay, shiftDay, type Entry } from "../workspace/model";
import { minute } from "../focus/clock";

export function reportPeriod(day: string, month: boolean, locale: Locale) {
  const first = month ? day.slice(0, 7) + "-01" : weekFor(day, locale)[0]!;
  const nextMonth = (step: number) => {
    const date = new Date(first + "T12:00");
    date.setMonth(date.getMonth() + step, 1);
    return localDay(date.getTime());
  };
  const until = month ? nextMonth(1) : shiftDay(first, 7);
  const previous = month ? nextMonth(-1) : shiftDay(first, -7);
  const dates: string[] = [];
  for (let date = first; date < until; date = shiftDay(date, 1)) dates.push(date);
  return { first, until, previous, dates };
}

export type Bucket = { ms: number; ids: Set<string> };
type Groups = Map<string, Bucket>;
function add(groups: Groups, key: string, ms: number, id: string) {
  const group = groups.get(key) ?? { ms: 0, ids: new Set<string>() };
  group.ms += ms;
  group.ids.add(id);
  groups.set(key, group);
}
export function summarize(history: Entry[], from: string, until: string) {
  const start = dayStart(from),
    end = dayStart(until);
  const days: Groups = new Map(),
    hours: Groups = new Map(),
    tasks: Groups = new Map(),
    categories: Groups = new Map(),
    activities: Groups = new Map();
  let total = 0;
  const entries: Entry[] = [];
  for (const entry of history) {
    let used = false;
    for (const interval of entry.intervals) {
      let pos = Math.max(start, interval.from);
      const stop = Math.min(end, interval.to);
      if (!(stop > pos)) continue;
      used = true;
      const ms = stop - pos;
      total += ms;
      add(tasks, interval.taskId ?? "", ms, entry.id);
      add(categories, interval.category ?? "", ms, entry.id);
      add(activities, entry.activity ?? "", ms, entry.id);
      while (pos < stop) {
        const date = new Date(pos);
        const day = localDay(pos);
        const hourEnd =
          pos + (60 - date.getMinutes()) * minute - date.getSeconds() * 1000 - date.getMilliseconds();
        const next = Math.min(stop, hourEnd, dayStart(shiftDay(day, 1)));
        add(days, day, next - pos, entry.id);
        add(hours, String(date.getHours()), next - pos, entry.id);
        pos = next;
      }
    }
    if (used) entries.push(entry);
  }
  const ratings = entries.flatMap((entry) => (entry.rating ? [entry.rating] : []));
  const quality = ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null;
  return { total, entries, days, hours, tasks, categories, activities, quality };
}
