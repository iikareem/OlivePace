import { weekFor } from "@/features/progress/progress";
import { localDay, shiftDay } from "@/features/workspace/model";
import { nameKey } from "@/features/planning/categories";
import type { Category } from "@/features/workspace/model";
import type { Locale } from "@/lib/preferences";

export type Kind = "task" | "idea" | "habit" | "goal" | "block" | "session";
export type Field = "date" | "time" | "minutes" | "priority" | "repeat" | "category" | "days" | "target" | "range";
export type Parsed = {
  title: string;
  spans: { from: number; to: number; field: Field }[];
  date?: string;
  time?: string;
  minutes?: number;
  priority?: 0 | 1 | 2;
  repeat?: "daily" | "weekly";
  category?: { id: string } | { name: string };
  days?: number[];
  target?: number;
  range?: { from: string; to: string };
};

type Context = { kind: Kind; now: number; weekLocale: Locale; categories: Category[]; ignored?: Field[] };
type Rule = {
  field: Field;
  pattern: string;
  apply: (match: RegExpExecArray) => boolean;
  bare?: (match: RegExpExecArray) => boolean;
  refuse?: boolean;
};

const UNDERSTOOD: Record<Kind, Field[]> = {
  task: ["category", "priority", "repeat", "time", "minutes", "date"],
  idea: [],
  habit: ["target", "days"],
  goal: ["date"],
  block: ["range", "time", "minutes", "date"],
  session: ["category", "range", "time", "minutes", "date"],
};
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ARABIC_DAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const PRIORITIES: Record<string, 0 | 1 | 2> = { high: 2, medium: 1, low: 0, عالية: 2, متوسطة: 1, قليلة: 0 };
// Longer phrases first, so "ساعة" alone is the last to match.
const HOURS: Record<string, number> = { "نص ساعة": 30, "ربع ساعة": 15, "ساعة ونص": 90, "ساعة وربع": 75, ساعة: 60 };
const DAY = "(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)";
const ARABIC_DAY = `(?:${ARABIC_DAYS.join("|")})`;
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
// A match starts and ends between whole words, with only closing punctuation allowed after it.
const START = "(?<![^\\s(])";
const END = "(?=[,،.;:!?)]*(?:\\s|$))";

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function localMinutes(now: number) {
  const date = new Date(now);
  return date.getHours() * 60 + date.getMinutes();
}

export function west(text: string) {
  return text.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function weekdayIndex(token: string) {
  const english = WEEKDAYS.findIndex((day) => day.startsWith(token.toLowerCase().slice(0, 3)));
  return english >= 0 ? english : ARABIC_DAYS.indexOf(token);
}

function nextWeekday(now: number, weekday: number) {
  const delta = (weekday - new Date(now).getDay() + 7) % 7 || 7;
  return shiftDay(localDay(now), delta);
}

function nextWeek(now: number, weekLocale: Locale) {
  return shiftDay(weekFor(localDay(now), weekLocale)[0]!, 7);
}

function nextWeekWeekday(now: number, weekday: number, weekLocale: Locale) {
  return weekFor(nextWeek(now, weekLocale), weekLocale).find((day) => new Date(day + "T12:00").getDay() === weekday)!;
}

function monthDay(day: number, month: number, now: number) {
  const on = (year: number) => {
    const date = new Date(year, month, day);
    return date.getMonth() === month && date.getDate() === day ? `${year}-${pad(month + 1)}-${pad(day)}` : null;
  };
  const year = new Date(now).getFullYear();
  const date = on(year);
  return date && date < localDay(now) ? on(year + 1) : date;
}

function clock(hour: number, minute: number, meridiem?: string) {
  const tag = (meridiem ?? "").toLowerCase();
  if (["pm", "العصر", "المغرب", "بالليل"].includes(tag) && hour < 12) hour += 12;
  if (["am", "الصبح"].includes(tag) && hour === 12) hour = 0;
  return hour > 23 || minute > 59 ? null : `${pad(hour)}:${pad(minute)}`;
}

function range(match: RegExpExecArray) {
  const [, fromHour, fromMinute = "0", fromTag, toHour, toMinute = "0", toTag] = match;
  const from = (tag?: string) => clock(Number(fromHour), Number(fromMinute), tag);
  const to = (tag?: string) => clock(Number(toHour), Number(toMinute), tag);
  const pairs = fromTag && toTag ? [[from(fromTag), to(toTag)]]
    : toTag ? [[from(toTag), to(toTag)], [from("am"), to(toTag)]]
    : fromTag ? [[from(fromTag), to(fromTag)], [from(fromTag), to("pm")]]
    : match[2] || match[5] ? [[from(), to()]] : [];
  const pair = pairs.find(([start, end]) => start && end && end > start);
  return pair && { from: pair[0]!, to: pair[1]! };
}

function quoted(text: string) {
  return [...text.matchAll(/"[^"]*"|“[^”]*”/g)].map((match) => ({ from: match.index, to: match.index + match[0].length }));
}

export function parseMinutes(text: string): number | null {
  const value = west(text).trim();
  const minutes = /^\d{1,3}$/.test(value)
    ? Number(value)
    : parse(value, { kind: "block", now: 0, weekLocale: "en", categories: [] }).minutes;
  return minutes || null;
}

export function parseDate(text: string, context: { now: number; weekLocale: Locale }): { date: string; time?: string } | null {
  const { date, time } = parse(text, { ...context, kind: "block", categories: [] });
  return date ? { date, time } : null;
}

// In a field that only holds a time, a bare number is an hour.
export function parseTime(text: string, now: number): string | null {
  const found = parse(text, { kind: "block", now, weekLocale: "en", categories: [] });
  const hour = /^\s*(\d{1,2})\s*$/.exec(west(text))?.[1];
  return found.range?.from ?? found.time ?? (hour && Number(hour) < 24 ? `${pad(Number(hour))}:00` : null);
}

export function parse(text: string, context: Context): Parsed {
  const { now, weekLocale } = context;
  const source = west(text);
  const spans: Parsed["spans"] = [];
  const parsed: Parsed = { title: text, spans };
  const fields = UNDERSTOOD[context.kind].filter((field) => !context.ignored?.includes(field));
  if (!fields.length) return parsed;
  const closed: { from: number; to: number }[] = quoted(text);

  const date = (value: string | null) => {
    if (value) parsed.date = value;
    return !!value;
  };
  const days = (match: RegExpExecArray) => match[0].match(new RegExp(`${DAY}|${ARABIC_DAY}`, "giu"))!.map(weekdayIndex);
  const onDays = (match: RegExpExecArray) => {
    parsed.days = [...new Set(days(match))].sort();
    return true;
  };
  const everyDay = () => {
    parsed.days = [0, 1, 2, 3, 4, 5, 6];
    return true;
  };
  const repeat = (value: "daily" | "weekly") => (match: RegExpExecArray) => {
    parsed.repeat = value;
    const weekday = match[1] ?? match[2];
    if (weekday && fields.includes("date")) parsed.date ??= nextWeekday(now, weekdayIndex(weekday));
    return true;
  };
  const single = (match: RegExpExecArray) => !/^(?:every|on)\s/i.test(match[0]) && days(match).length === 1;

  const all: Rule[] = [
    { field: "category", pattern: "#([\\p{L}\\p{N}_-]+)", apply: (match) => {
      const found = context.categories.find((item) => item.status === "active" && nameKey(item.name) === nameKey(match[1]!));
      parsed.category = found ? { id: found.id } : { name: text.slice(match.index + 1, match.index + match[0].length) };
      return true;
    } },
    { field: "priority", pattern: `!(${Object.keys(PRIORITIES).join("|")})`, apply: (match) => {
      parsed.priority = PRIORITIES[match[1]!.toLowerCase()];
      return true;
    } },
    { field: "target", pattern: "([1-7])\\s*(?:times a week|مرات في الأسبوع)", apply: (match) => {
      parsed.target = Number(match[1]);
      return true;
    } },
    { field: "days", pattern: "every day|كل يوم", apply: everyDay },
    { field: "days", pattern: "daily", apply: everyDay, bare: () => true },
    { field: "days", pattern: `(?:(?:every|on)\\s+)?${DAY}(?:(?:,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)${DAY})*`, apply: onDays, bare: single },
    { field: "days", pattern: `(?:كل|يوم)\\s+${ARABIC_DAY}(?:(?:\\s*،\\s*|\\s+)و?${ARABIC_DAY})*`, apply: onDays },
    { field: "repeat", pattern: "every day|كل يوم", apply: repeat("daily") },
    { field: "repeat", pattern: `every (${DAY})|كل (${ARABIC_DAY})`, apply: repeat("weekly") },
    { field: "repeat", pattern: "every week|كل أسبوع", apply: repeat("weekly") },
    { field: "repeat", pattern: "daily", apply: repeat("daily"), bare: () => true },
    { field: "repeat", pattern: "weekly", apply: repeat("weekly"), bare: () => true },
    { field: "range", pattern: "(?:from\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?(?:\\s*[-–]\\s*|\\s+to\\s+)(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?", refuse: true, apply: (match) => {
      parsed.range = range(match);
      return !!parsed.range;
    } },
    { field: "time", pattern: "(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)|(?:at\\s+)?(\\d{1,2}):(\\d{2})|الساعة\\s+(\\d{1,2})(?::(\\d{2}))?(?:\\s+(الصبح|العصر|المغرب|بالليل))?", apply: (match) => {
      const value = clock(Number(match[1] ?? match[4] ?? match[6]), Number(match[2] ?? match[5] ?? match[7] ?? 0), match[3] ?? match[8]);
      if (value) parsed.time = value;
      return !!value;
    } },
    { field: "minutes", pattern: `(?:for\\s+)?(?:(\\d{1,2})\\s*h(?:\\s*(\\d{1,2})\\s*m|\\s*(\\d{1,2})(?=\\s*$))?|(\\d{1,3})\\s*(?:minutes|mins|min|m|دقيقة|دقايق|د)|(${Object.keys(HOURS).join("|")}))`, bare: (match) => !/^for\s/i.test(match[0]), apply: (match) => {
      parsed.minutes = match[1] ? Number(match[1]) * 60 + Number(match[2] ?? match[3] ?? 0) : match[4] ? Number(match[4]) : HOURS[match[5]!];
      return true;
    } },
    { field: "date", pattern: "بعد بكره|بعد بكرة", apply: () => date(shiftDay(localDay(now), 2)) },
    { field: "date", pattern: "(?:(?:on|by|for)\\s+)?(?:today|tonight|النهارده)", apply: () => date(localDay(now)) },
    { field: "date", pattern: "(?:(?:on|by|for)\\s+)?(?:tomorrow|tmrw|بكره|بكرة)", apply: () => date(shiftDay(localDay(now), 1)) },
    { field: "date", pattern: "(?:(?:by|for)\\s+)?(?:next week|الأسبوع الجاي)", apply: () => date(nextWeek(now, weekLocale)) },
    { field: "date", pattern: `(?:(?:on|by|for)\\s+)?(\\d{1,2})\\s+(${MONTH})`, apply: (match) =>
      date(monthDay(Number(match[1]), MONTHS.indexOf(match[2]!.toLowerCase().slice(0, 3)), now)) },
    { field: "date", pattern: `(?<!every\\s+)(?:(?:on|by|for)\\s+)?(next\\s+)?(${DAY})|يوم\\s+(${ARABIC_DAY})`, bare: (match) => !!match[2] && match[0] === match[2], apply: (match) => {
      const weekday = weekdayIndex(match[2] ?? match[3]!);
      return date(match[1] ? nextWeekWeekday(now, weekday, weekLocale) : nextWeekday(now, weekday));
    } },
  ];
  const rules = all.filter((rule) => fields.includes(rule.field));

  const beside = (from: number, to: number) => spans.some((span) =>
    /^[\s,،]*$/.test(span.to <= from ? source.slice(span.to, from) : source.slice(to, span.from)));
  const last = (to: number) => /^[\s,،.;:!?)]*$/.test(source.slice(to));
  const search = (allowed: (from: number, to: number) => boolean) => {
    let found = false;
    for (const { field, pattern, apply, bare, refuse } of rules) {
      const re = new RegExp(`${START}(?:${pattern})${END}`, "giu");
      let match: RegExpExecArray | null;
      while (parsed[field] === undefined && (match = re.exec(source))) {
        const from = match.index;
        const to = from + match[0].length;
        re.lastIndex = from + 1;
        if ([...spans, ...closed].some((span) => from < span.to && to > span.from)) continue;
        if (bare?.(match) && !allowed(from, to)) continue;
        if (apply(match)) {
          spans.push({ from, to, field });
          found = true;
        } else if (refuse) closed.push({ from, to });
      }
    }
    return found;
  };
  // A bare word counts at the end of the line, or beside something already recognised.
  search((_, to) => last(to));
  while (search(beside));

  if (parsed.days) parsed.target ??= parsed.days.length;
  if (parsed.repeat && fields.includes("date")) parsed.date ??= localDay(now);
  if (parsed.time && fields.includes("date")) {
    const [hour, minute] = parsed.time.split(":").map(Number);
    parsed.date ??= shiftDay(localDay(now), hour! * 60 + minute! <= localMinutes(now) ? 1 : 0);
  }

  if (!spans.length) return parsed;
  spans.sort((a, b) => a.from - b.from);
  let title = "";
  let at = 0;
  for (const span of spans) {
    title += text.slice(at, span.from);
    at = span.to;
  }
  parsed.title = (title + text.slice(at)).replace(/\s+/g, " ").replace(/[\s,،]+$/, "").trim();
  return parsed;
}
