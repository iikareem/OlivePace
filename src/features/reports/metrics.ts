import type { Locale } from "@/lib/preferences";
import { weekFor } from "../progress/progress";
import { dayStart, localDay, shiftDay, type Entry } from "../workspace/model";
import { minute, type Allocation, type Interval } from "../focus/clock";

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

export const ranges = [
  "today",
  "yesterday",
  "week",
  "lastWeek",
  "month",
  "lastMonth",
  "year",
  "custom",
] as const;
export type ReportRange = (typeof ranges)[number];
export type Window = { first: string; until: string };
export type Scope = {
  categories?: string[];
  taskId?: string;
  activity?: string;
  ids?: Set<string>;
  hour?: number;
  day?: string;
};

function validDay(day: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(day) &&
    day >= "1900-01-01" &&
    day <= "9998-12-31" &&
    Number.isFinite(dayStart(day)) &&
    localDay(dayStart(day)) === day
  );
}

export function reportWindow(
  today: string,
  range: ReportRange,
  locale: Locale,
  start = "",
  end = "",
): Window | null {
  if (range === "custom")
    return validDay(start) && validDay(end) && start <= end
      ? { first: start, until: shiftDay(end, 1) }
      : null;
  if (range === "year")
    return { first: today.slice(0, 4) + "-01-01", until: Number(today.slice(0, 4)) + 1 + "-01-01" };
  if (range === "today" || range === "yesterday") {
    const first = range === "today" ? today : shiftDay(today, -1);
    return { first, until: shiftDay(first, 1) };
  }
  const period = reportPeriod(today, range === "month" || range === "lastMonth", locale);
  return range === "lastWeek" || range === "lastMonth"
    ? { first: period.previous, until: period.first }
    : { first: period.first, until: period.until };
}

export function categoryKey(span: Allocation) {
  return span.categoryId ?? span.category ?? "";
}

export type Bucket = { ms: number; ids: Set<string> };
type Groups = Map<string, Bucket>;
function add(groups: Groups, key: string, ms: number, id: string) {
  const group = groups.get(key) ?? { ms: 0, ids: new Set<string>() };
  group.ms += ms;
  group.ids.add(id);
  groups.set(key, group);
}
export function summarize(history: Entry[], from: string, until: string, scope: Scope = {}) {
  const start = dayStart(from),
    end = dayStart(until);
  const days: Groups = new Map(),
    hours: Groups = new Map(),
    tasks: Groups = new Map(),
    categories: Groups = new Map(),
    activities: Groups = new Map();
  let total = 0;
  const entries: Entry[] = [];
  const portions = new Map<string, Interval[]>();
  const selected = scope.categories?.length ? new Set(scope.categories) : null;
  for (const entry of history) {
    if (scope.ids && !scope.ids.has(entry.id)) continue;
    if (scope.activity !== undefined && (entry.activity ?? "") !== scope.activity) continue;
    const matched: Interval[] = [];
    for (const interval of entry.intervals) {
      if (selected && !selected.has(categoryKey(interval))) continue;
      if (scope.taskId !== undefined && (interval.taskId ?? "") !== scope.taskId) continue;
      let pos = Math.max(start, interval.from);
      const stop = Math.min(end, interval.to);
      if (!(stop > pos)) continue;
      if (scope.hour === undefined && !scope.day) matched.push({ ...interval, from: pos, to: stop });
      while (pos < stop) {
        const date = new Date(pos);
        const day = localDay(pos);
        const hourEnd =
          pos + (60 - date.getMinutes()) * minute - date.getSeconds() * 1000 - date.getMilliseconds();
        const next = Math.min(stop, hourEnd, dayStart(shiftDay(day, 1)));
        if (
          (!scope.day || day === scope.day) &&
          (scope.hour === undefined || scope.hour === date.getHours())
        ) {
          if (scope.hour !== undefined || scope.day) matched.push({ ...interval, from: pos, to: next });
          add(days, day, next - pos, entry.id);
          add(hours, String(date.getHours()), next - pos, entry.id);
        }
        pos = next;
      }
    }
    if (!matched.length) continue;
    for (const span of matched) {
      const ms = span.to - span.from;
      total += ms;
      add(tasks, span.taskId ?? "", ms, entry.id);
      add(categories, categoryKey(span), ms, entry.id);
      add(activities, entry.activity ?? "", ms, entry.id);
    }
    portions.set(entry.id, matched);
    entries.push(entry);
  }
  const ratings = entries.flatMap((entry) => (entry.rating ? [entry.rating] : []));
  const quality = ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null;
  return { total, entries, days, hours, tasks, categories, activities, quality, portions };
}
