import { soundIds } from "../focus/sounds";
import { palettes } from "../../lib/preferences";
import { z } from "zod";
import { items } from "../garden/rewards";
import { categoryIcons, type Data, type HabitSchedule } from "../workspace/model";
import { isFallback, nameKey } from "../planning/categories";
import { targetLimit } from "../progress/progress";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,70}$/);
const day = z.iso.date().refine((d) => d >= "1900-01-01" && d <= "9998-12-31");
const optionalDay = z.union([day, z.literal("")]);
const stamp = z.int().min(0).max(253370764799000);
const label = z.string().trim().min(1).max(180);
const category = z.string().max(60);
const categoryRecord = z.strictObject({
  id: z.uuid(),
  name: category.refine((name) => !isFallback(name)),
  description: z.string().max(400).optional(),
  color: z.string().regex(/^#[\da-fA-F]{6}$/),
  icon: z.enum(categoryIcons),
  status: z.enum(["active", "archived", "removed"]),
  createdAt: stamp,
  updatedAt: stamp,
}).refine((c) => c.updatedAt >= c.createdAt);
const named = { id, title: label, ar: label.optional() };
const bool = z.boolean();
const distinct = <T>(values: T[]) => new Set(values).size === values.length;
const refs = z.array(id).refine(distinct);
const cosmetic = id.refine((value) => items.some((item) => item.id === value));
const dates = z.array(day).refine(distinct);
const mode = z.enum(["pomodoro", "stopwatch", "flowtime"]);
const minutes = z.int().positive().max(1440);
const profile = z.strictObject({
  ...named,
  mode,
  duration: minutes,
  short: minutes,
  long: minutes,
  rounds: z.int().min(1).max(12),
  autoBreak: bool,
  autoFocus: bool,
  activity: category,
  style: z.enum(["circular", "digital", "minimal", "bar"]),
  accent: z.string().regex(/^(#[\da-fA-F]{6})?$/),
  background: z.enum(["plain", "morning", "evening"]),
  sound: z.enum(["off", "rain", "brown"]),
});
const span = z
  .strictObject({ from: stamp, to: stamp, taskId: id.nullable(), category: category.optional(), categoryId: z.uuid().optional() })
  .refine((i) => i.to > i.from);
const spans = z
  .array(span)
  .refine((items) => items.every((item, i) => i === 0 || item.from >= items[i - 1]!.to));
const task = z.strictObject({
  ...named,
  done: bool,
  date: optionalDay,
  pinnedOn: day.optional(),
  minutes: z.int().min(0).max(100000),
  priority: z.int().min(0).max(2),
  category,
  categoryId: z.uuid().optional(),
  completedCategoryId: z.uuid().nullable().optional(),
  archivedBy: z.uuid().optional(),
  removed: bool.optional(),
  parent: id.optional(),
  habits: refs.optional(),
  goals: refs.optional(),
  completed: day.optional(),
  repeat: z.enum(["daily", "weekly"]).optional(),
  template: id.optional(),
  occurrence: day.optional(),
  queued: bool.optional(),
  archived: bool.optional(),
  dueTime: z
    .string()
    .regex(/^((?:[01]\d|2[0-3]):[0-5]\d)?$/)
    .optional(),
});
const categoryRefs = z.array(z.uuid()).refine(distinct).optional();
const scheduleFields = {
  days: z.array(z.int().min(0).max(6)).min(1).max(7).refine(distinct),
  target: z.int().min(1),
  period: z.enum(["week", "month", "custom"]).optional(),
  every: z.int().min(1).max(3650).optional(),
};
const validSchedule = (h: HabitSchedule) =>
  (h.period === "custom") === (h.every !== undefined) && h.target <= targetLimit(h.period, h.days, h.every);
const habit = z
  .strictObject({
    ...named,
    ...scheduleFields,
    previous: z.array(z.strictObject({ ...scheduleFields, until: day }).refine(validSchedule)).optional(),
    categoryIds: categoryRefs,
    checks: dates,
    rest: dates,
    since: day,
    archived: bool.optional(),
  })
  .refine(validSchedule)
  .refine(h => h.previous?.every((row, i, rows) => row.until > (rows[i - 1]?.until ?? h.since)) ?? true);
const session = z
  .strictObject({
    id,
    mode: z.union([mode, z.literal("manual")]),
    intervals: spans,
    day,
    finished: stamp,
    habitIds: refs.optional(),
    note: z.string().max(1000).optional(),
    rating: z.int().min(1).max(5).optional(),
    activity: category.optional(),
  })
  .refine((e) => e.intervals.length > 0 && e.intervals.at(-1)?.to === e.finished);
const clock = z
  .strictObject({
    id,
    mode,
    phase: z.enum(["focus", "break"]),
    started: stamp,
    since: stamp.nullable(),
    target: z.int().positive().nullable(),
    taskId: id.nullable(),
    intervals: spans,
    overtime: bool.optional(),
    previousId: id.optional(),
    alertDevice: z.uuid().optional(),
    breakKind: z.enum(["short", "long"]).optional(),
    settings: profile.optional(),
    activity: category.optional(),
    category: category.optional(),
    categoryId: z.uuid().optional(),
  })
  .refine((c) => {
    const timed = c.phase === "break" || (c.mode === "pomodoro" && !c.overtime);
    return (
      (c.target !== null) === timed &&
      (!c.overtime || (c.phase === "focus" && c.mode === "pomodoro")) &&
      c.started <= (c.intervals[0]?.from ?? c.started) &&
      (c.since === null || c.since >= (c.intervals.at(-1)?.to ?? c.started))
    );
  });
const widgets = z
  .array(
    z.strictObject({
      id: z.enum(["timer", "daily", "tasks", "habits", "goals"]),
      hidden: bool,
      large: bool,
    }),
  )
  .length(5)
  .refine((items) => distinct(items.map((i) => i.id)) && items.some((i) => !i.hidden));
const locale = z.enum(["en", "ar-EG"]);

export const dataSchema = z
  .strictObject({
    tasks: z.array(task),
    categories: z.array(categoryRecord).optional(),
    planView: z.enum(["list", "categories"]).optional(),
    insightGroup: z.enum(["tasks", "categories", "activities"]).optional(),
    insightChart: z.enum(["bars", "donut", "table"]).optional(),
    habits: z.array(habit),
    goals: z.array(
      z.strictObject({
        ...named,
        due: optionalDay,
        categoryIds: categoryRefs,
        done: bool,
        milestones: z.array(z.strictObject({ ...named, done: bool })),
      }),
    ),
    history: z.array(session),
    clock: clock.nullable(),
    rounds: z.int().nonnegative(),
    selected: id.nullable(),
    suggestion: z.int().nonnegative().max(1440),
    daily: z.int().min(0).max(1440),
    profile,
    breakProfile: profile.optional(),
    profiles: z.array(profile),
    oneOff: profile.optional(),
    defaults: profile.optional(),
    inbox: z.array(z.strictObject(named)),
    blocks: z.array(
      z
        .strictObject({ ...named, from: stamp, to: stamp, taskId: id.optional() })
        .refine((b) => b.to > b.from),
    ),
    reviews: z.record(z.string().regex(/^(week|month)-\d{4}-\d\d-\d\d(-next)?$/), z.string().max(2000)),
    home: z.enum(["today", "focus"]),
    rewards: z.enum(["off", "minimal", "full"]),
    companion: label.max(30),
    inventory: z.array(cosmetic).refine(distinct),
    notifications: bool,
    alertDevice: z.uuid().optional(),
    audio: z.strictObject({
      focus: z.enum(soundIds),
      short: z.enum(soundIds),
      long: z.enum(soundIds),
      volume: z.int().min(0).max(100),
      ticking: bool,
      muted: bool,
    }).optional(),
    shortcuts: bool.optional(),
    pot: cosmetic.optional(),
    weekLocale: locale.optional(),
    dismissedDay: day.optional(),
    layouts: z.strictObject({ desktop: widgets.optional(), phone: widgets.optional() }).optional(),
    language: locale.optional(),
    theme: z.enum(["light", "dark", "system"]).optional(),
    palette: z.enum(palettes).optional(),
    floatingDisplay: z.enum(["minimal", "compact", "expanded"]).optional(),
    zone: z.string().max(80).optional(),
  })
  .refine(validLinks, "Invalid reference, duplicate ID or overlapping time");

function validLinks(d: Data) {
  if (d.pot && !d.inventory.includes(d.pot)) return false;
  if (d.profiles.some((p) => p.id === "default")) return false;
  const tasks = new Map(d.tasks.map((t) => [t.id, t]));
  const categories = new Map(d.categories?.map((c) => [c.id, c]));
  if (categories.size !== (d.categories?.length ?? 0)) return false;
  if ([...d.habits, ...d.goals].some(item => item.categoryIds?.some(id => !categories.has(id)))) return false;
  if (!distinct([...categories.values()].filter((c) => c.status !== "removed").map((c) => nameKey(c.name)))) return false;
  if (d.clock?.categoryId && !categories.has(d.clock.categoryId)) return false;
  if (d.tasks.some((t) => {
    const category = t.categoryId && categories.get(t.categoryId);
    return (t.categoryId && (!category || category.status === "removed" ||
        category.name !== t.category || (category.status === "archived" && !t.archived))) ||
      (t.completedCategoryId && (!t.done || !categories.has(t.completedCategoryId))) ||
      (t.removed && !t.archived) ||
      (t.archivedBy && (!t.archived || t.archivedBy !== t.categoryId || !category || category.status !== "archived"));
  })) return false;
  const habits = new Set(d.habits.map((h) => h.id));
  const goals = new Set(d.goals.map((g) => g.id));
  const sessions = d.clock ? [...d.history, d.clock] : d.history;
  if (sessions.some((s) => s.intervals.some((i) => i.categoryId && !categories.has(i.categoryId)))) return false;
  const lists = [
    d.tasks,
    d.habits,
    d.goals,
    d.goals.flatMap((g) => g.milestones),
    sessions,
    d.inbox,
    d.profiles,
    d.blocks,
  ];
  if (!lists.every((list) => distinct(list.map((item) => item.id)))) return false;
  if ((d.selected && !tasks.has(d.selected)) || (d.clock?.taskId && !tasks.has(d.clock.taskId)))
    return false;
  if (d.blocks.some((b) => b.taskId && !tasks.has(b.taskId))) return false;
  if (
    d.tasks.some(
      (t) =>
        (t.parent && (!tasks.has(t.parent) || tasks.get(t.parent)?.parent)) ||
        (t.repeat && !t.date) ||
        !!t.template !== !!t.occurrence ||
        (t.template &&
          (t.template === t.id || !tasks.has(t.template) || tasks.get(t.template)?.template || t.repeat)) ||
        t.habits?.some((id) => !habits.has(id)) ||
        t.goals?.some((id) => !goals.has(id)),
    )
  )
    return false;
  if (!distinct(d.tasks.filter((t) => t.template).map((t) => t.template + "/" + t.occurrence)))
    return false;
  if (d.history.some((s) => s.habitIds?.some((id) => !habits.has(id)))) return false;
  const intervals = sessions
    .flatMap((s) => ("phase" in s && s.phase === "break" ? [] : s.intervals))
    .sort((a, b) => a.from - b.from);
  return intervals.every(
    (item, i) => (!item.taskId || tasks.has(item.taskId)) && (i === 0 || item.from >= intervals[i - 1]!.to),
  );
}
