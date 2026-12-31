import { categoryColors } from "@/features/planning/categories";
import { dataSchema } from "@/features/data/schema";
import { defaultLayout } from "@/features/workspace/layout";
import type { Data, Profile, Task } from "@/features/workspace/model";
import { FIXTURE_NOW } from "./fixture";

const minute = 60_000;
const clock = (data: Data) => data.clock!;
const since = (minutes: number) => ({ started: FIXTURE_NOW - minutes * minute, since: FIXTURE_NOW - minutes * minute });
// Nothing else may be recorded where a longer session runs.
const clear = (data: Data, minutes: number) => data.history.filter((entry) => entry.finished <= FIXTURE_NOW - minutes * minute);
const words = "Write the introduction for the project page and check every link, name, picture and date before sending it to the team ";

const translated: Record<string, string> = { Portfolio: "البورتفوليو", Design: "التصميم", Learning: "التعلّم", Admin: "الإدارة" };

const look = (data: Data, change: Partial<Profile>): Partial<Data> => ({
  profile: { ...data.profile, ...change },
  clock: data.clock && { ...data.clock, settings: { ...data.clock.settings!, ...change } },
});

// Days 35, 95, 64, 110 and 20 minutes, categories 156, 92, 52 and 24, quality 4.2. The image draws 60 and 24 for
// Tuesday and Thursday, but lists one session of 20 minutes today and nothing between it and yesterday's.
function insightsHistory(data: Data): Data["history"] {
  const [portfolio, design, learning, admin] = data.categories!;
  const rows: [string, string, number, string | null, typeof portfolio, number, string?][] = [
    ["2026-12-31", "09:20", 20, "outline", portfolio, 4, "practice"], ["2026-12-30", "14:10", 42, "images", design, 4],
    ["2026-12-30", "10:00", 28, null, learning, 5], ["2026-12-30", "08:32", 40, "intro", portfolio, 5, "practice"],
    ["2026-12-29", "16:00", 10, "intro", portfolio, 4], ["2026-12-29", "10:30", 24, null, admin, 4], ["2026-12-29", "09:00", 30, "images", design, 4],
    ["2026-12-28", "17:00", 6, "intro", portfolio, 4], ["2026-12-28", "15:00", 20, "images", design, 4], ["2026-12-28", "11:51", 15, "outline", portfolio, 4],
    ["2026-12-28", "08:48", 24, "notes", learning, 4], ["2026-12-28", "07:48", 30, "intro", portfolio, 5, "practice"],
    ["2026-12-27", "11:05", 21, "intro", portfolio, 4], ["2026-12-27", "10:46", 14, "intro", portfolio, 4],
  ];
  return rows.map(([day, time, minutes, taskId, category, rating, habit], index) => {
    const from = Date.parse(`${day}T${time}:00+02:00`);
    const to = from + minutes * minute;
    return { id: `week-${index}`, mode: "pomodoro", day, finished: to, rating, habitIds: habit ? [habit] : undefined, intervals: [{ from, to, taskId, category: category!.name, categoryId: category!.id }] };
  });
}

function everyDay(data: Data, first: string, last: string, step = 1): Data["history"] {
  const rows: Data["history"] = [];
  for (let day = Date.parse(`${last}T00:00:00Z`), index = 0; day >= Date.parse(`${first}T00:00:00Z`); day -= step * 24 * 60 * minute, index++) {
    if (index % 6 === 5) continue;
    const category = data.categories![index % 4]!;
    const date = new Date(day).toISOString().slice(0, 10);
    const from = Date.parse(`${date}T0${6 + (index * 7) % 3}:15:00Z`);
    const to = from + (10 + (index * 37) % 110) * minute;
    rows.push({ id: `day-${date}`, mode: "pomodoro", day: date, finished: to, rating: 1 + index % 5, activity: index % 3 ? "Writing" : undefined, intervals: [{ from, to, taskId: ["intro", "images", "notes", null][index % 4]!, category: category.name, categoryId: category.id }] });
  }
  return rows;
}

const changes: Record<string, (data: Data) => Partial<Data>> = {
  focusSample: (data) => ({
    tasks: data.tasks.map((task) => ["intro", "images", "notes"].includes(task.id) ? { ...task, queued: true } : task),
    ...(data.theme === "dark" ? look(data, { background: "evening" }) : {}),
  }),
  todaySample: (data) => {
    const history = data.history.map((entry) => entry.id === "s-today" ? { ...entry, habitIds: ["practice"] } : entry);
    if (data.language !== "ar-EG") return { history };
    const rename = <T extends { category?: string }>(item: T) => item.category ? { ...item, category: translated[item.category] ?? item.category } : item;
    return {
      categories: data.categories!.map((item) => ({ ...item, name: translated[item.name] ?? item.name })),
      tasks: data.tasks.map(rename),
      history: history.map((entry) => ({ ...entry, intervals: entry.intervals.map(rename) })),
      clock: rename(clock(data)),
    };
  },
  // The Plan images leave out the empty Admin category and every focused minute.
  planSample: (data) => ({ history: [], categories: data.categories!.filter((item) => item.name !== "Admin") }),
  // The task in the sheet is queued and has 12 focused minutes. It has a subtask, so it cannot get a parent itself and shows no row for one.
  editorSample: (data) => ({
    ...changes.planSample!(data),
    history: data.history.filter((entry) => entry.id === "s-fri").map((entry) => ({
      ...entry, finished: entry.finished - 13 * minute, intervals: entry.intervals.map((span) => ({ ...span, to: span.to - 13 * minute })),
    })),
    tasks: [
      ...data.tasks.map((task) => task.id === "images" ? { ...task, queued: true } : task),
      { id: "sorted", title: "Sort the photos", done: true, date: "2026-12-24", minutes: 0, priority: 0, category: "Design", categoryId: data.categories![1]!.id, parent: "images", archived: true },
    ],
  }),
  editorMenuSample: (data) => ({ ...changes.editorSample!(data), categories: data.categories }),
  // Today's focus session also counts for the first habit in the image.
  habitsSample: (data) => ({ history: data.history.map((entry) => entry.id === "s-today" ? { ...entry, habitIds: ["practice"] } : entry) }),
  // The image counts four linked tasks.
  goalsSample: (data) => ({ tasks: data.tasks.map((task) => task.id === "draft" ? { ...task, goals: ["portfolio"] } : task) }),
  // The image wants 14 sessions this week and leaves the fourth habit out. Its own numbers disagree in two places, see insightsHistory.
  insightsSample: (data) => ({ insightGroup: "categories", history: insightsHistory(data), habits: data.habits.filter((habit) => habit.id !== "typing") }),
  // Level 5 with 240 XP, ten hours of focus and no more than 75 minutes at once. The older days stand apart, so the streak stays nine.
  gardenSample: (data) => ({
    history: [...data.history.filter((entry) => entry.day >= "2026-12-23"), ...Array.from({ length: 21 }, (_, index) => {
      const from = Date.parse("2026-12-10T09:00:00+02:00") - index * 48 * 60 * minute;
      const to = from + (index < 20 ? 75 : 34) * minute;
      return { id: `older-${index}`, mode: "pomodoro" as const, day: new Date(from).toISOString().slice(0, 10), finished: to, intervals: [{ from, to, taskId: null }] };
    })],
  }),
  // The sounds the image shows, with this Mac chosen for them.
  settingsSample: () => ({ audio: { focus: "zen", short: "chime", long: "crystal", ticking: false, muted: false, volume: 60 }, alertDevice: "99999999-9999-4999-8999-999999999999" }),
  // What two devices had before they went apart, and what each did since. The Today page behind the
  // sheet shows the outline as done, but the sheet says only the other device finished it.
  pastClashBase: (data) => ({
    ...changes.todaySample!(data),
    clock: { ...clock(data) },
    habits: data.habits.filter((habit) => !habit.archived),
    tasks: data.tasks.filter((task) => task.id !== "draft").map((task) => task.id === "notes" ? { ...task, title: "Review notes" }
      : task.id === "outline" ? { ...task, done: false, completed: undefined, completedCategoryId: undefined } : task),
  }),
  pastClashHere: (data) => ({
    tasks: [...data.tasks.map((task) => task.id === "notes" ? { ...task, title: "Review this week’s notes" } : task),
      { id: "draft", title: "Draft the cover layout", ar: "جهّز تخطيط الغلاف", done: false, date: "2027-01-02", minutes: 60, priority: 0, category: "Design", categoryId: data.categories![1]!.id }],
  }),
  pastClashThere: (data) => ({
    tasks: data.tasks.map((task) => task.id === "outline" ? { ...task, done: true, completed: "2026-12-31", completedCategoryId: task.categoryId } : task),
    history: [...data.history, { ...data.history[0]!, id: "s-more", intervals: data.history[0]!.intervals.map((span) => ({ ...span, from: span.from - 90 * minute, to: span.to - 90 * minute })), finished: data.history[0]!.finished - 90 * minute }],
  }),
  manyClashBase: () => ({}),
  manyClashHere: (data) => ({ clock: null, tasks: data.tasks.map((task) => ({ ...task, title: words + task.title, ar: undefined })), daily: 30, habits: data.habits.map((habit) => ({ ...habit, title: `${habit.title} daily`, ar: undefined })) }),
  manyClashThere: () => ({ history: [], blocks: [], daily: 200 }),
  // Made with the web app, which has rules this app keeps and counts but does not offer.
  web: (data) => {
    const task = { done: false, minutes: 0, priority: 0, category: "" };
    const learning = data.categories![2]!.id;
    return {
      tasks: [...data.tasks,
        { ...task, id: "far", title: "Book the printer", date: "2027-01-20", pinnedOn: "2026-12-31" },
        { ...task, id: "undated", title: "Water the plants", date: "", pinnedOn: "2026-12-31" },
        { ...task, id: "unpinned", title: "Sort the shelves", date: "", pinnedOn: "2026-12-30" }],
      habits: data.habits.map((habit) => habit.id === "practice" ? { ...habit, period: "month", target: 12, categoryIds: [data.categories![0]!.id] }
        : habit.id === "read" ? { ...habit, period: "custom", every: 10, target: 5, previous: [{ days: [1, 3], target: 2, until: "2026-12-20" }] }
        : habit.id === "walk" ? { ...habit, categoryIds: [learning] } : habit),
      goals: data.goals.map((goal) => goal.id === "typing-goal" ? { ...goal, categoryIds: [learning] } : goal),
    };
  },
  star: () => ({ clock: null }),
  quiet: () => ({ rewards: "minimal" }),
  rewardless: () => ({ rewards: "off" }),
  dismissed: () => ({ dismissedDay: "2026-12-31" }),
  young: (data) => ({ history: data.history.slice(0, 1).map((entry) => ({ ...entry, habitIds: undefined })), tasks: data.tasks.map((task) => ({ ...task, done: false, completed: undefined, completedCategoryId: undefined, goals: undefined })), habits: [], goals: [], reviews: {}, inventory: [], pot: undefined, companion: "Oliver the thirty letter friend".slice(0, 30) }),
  everyday: (data) => ({ insightGroup: "categories", daily: 60, history: [...data.history, ...everyDay(data, "2025-12-20", "2026-12-20")] }),
  decade: (data) => ({ insightGroup: "categories", history: [...data.history, ...everyDay(data, "2017-03-04", "2026-12-20", 3)] }),
  nohistory: () => ({ history: [], reviews: {} }),
  donut: () => ({ insightChart: "donut" }),
  table: () => ({ insightChart: "table" }),
  bycategory: () => ({ insightGroup: "categories" }),
  // For reference only, the image also omits the Oli line.
  asimage: (data) => {
    const today = changes.todaySample!(data);
    return { ...today, ...changes.focusSample!({ ...data, ...today }), rewards: "minimal" };
  },
  idle: () => ({ clock: null }),
  free: () => ({ clock: null, selected: null }),
  suggestion: () => ({ clock: null, suggestion: 5, rounds: 1 }),
  paused: (data) => ({ clock: { ...clock(data), since: null, intervals: [{ from: clock(data).started, to: FIXTURE_NOW, taskId: "intro" }] } }),
  reached: (data) => ({ clock: { ...clock(data), target: 3 * minute } }),
  finished: (data) => ({ clock: { ...clock(data), ...since(25) }, history: clear(data, 25) }),
  break: (data) => ({ clock: { ...clock(data), ...since(1), phase: "break", taskId: null, target: 5 * minute, breakKind: "short", category: undefined, categoryId: undefined }, rounds: 1 }),
  breakover: (data) => ({ clock: { ...clock(data), ...since(6), phase: "break", taskId: null, target: 5 * minute, breakKind: "short", category: undefined, categoryId: undefined }, rounds: 1 }),
  stopwatch: (data) => ({ clock: { ...clock(data), mode: "stopwatch", target: null } }),
  flowtime: (data) => ({ clock: { ...clock(data), mode: "flowtime", target: null } }),
  overtime: (data) => ({ clock: { ...clock(data), target: null, overtime: true } }),
  empty: () => ({ tasks: [], habits: [], goals: [], history: [], blocks: [], inbox: [], clock: null, selected: null }),
  long: (data) => {
    const category = { ...data.categories![0]!, id: "55555555-5555-4555-8555-555555555555", name: "Research and writing for the new portfolio website project".padEnd(60, "s"), color: categoryColors[5]! };
    const named = { category: category.name, categoryId: category.id };
    const tasks: Task[] = Array.from({ length: 300 }, (_, index) => ({
      id: `long-${index}`, title: `${index + 1} ${words.repeat(2)}`.slice(0, 180).trim(), done: index % 7 === 6, completed: index % 7 === 6 ? "2026-12-31" : undefined,
      date: index % 3 === 2 && index % 7 !== 6 ? "2026-12-28" : "2026-12-31", minutes: index === 1 ? 100_000 : 25 + index, priority: index % 3, ...named,
    }));
    const elapsed = 9 * 60 + 59 + 59 / 60;
    return {
      categories: [...data.categories!, category],
      tasks: [...tasks, ...data.tasks],
      selected: "long-0",
      habits: Array.from({ length: 12 }, (_, index) => ({ ...data.habits[index % 3]!, id: index < 3 ? data.habits[index]!.id : `habit-${index}`, title: `${index + 1} ${words}`.slice(0, 120).trim(), ar: undefined })),
      blocks: [],
      history: clear(data, elapsed),
      clock: { ...clock(data), ...since(elapsed), mode: "stopwatch", target: null, taskId: "long-0", ...named },
    };
  },
  busy: () => {
    const day = (hours: number) => Date.parse("2026-12-31T00:00:00+02:00") + hours * 60 * minute;
    const block = (id: string, title: string, from: number, to: number, taskId?: string) => ({ id, title, from: day(from), to: day(to), taskId });
    return { blocks: [
      block("night", "Late flight home", -2, 1.5), block("a", "Project introduction", 9.5, 11, "intro"), block("b", "Call with Mona about the cover and the photos", 10, 10.5),
      block("c", "Case study images", 10.25, 12, "images"), block("d", "Lunch", 12, 13), block("e", "Short check", 13, 13.25), block("f", words, 23, 26, "notes"),
    ] };
  },
  shelved: (data) => ({
    categories: data.categories!.map((item) => item.name === "Learning" ? { ...item, status: "archived" as const } : item),
    tasks: data.tasks.map((task) => ["outline", "notes"].includes(task.id) ? { ...task, archived: true } : task.id === "draft" ? { ...task, archived: true, removed: true } : task),
  }),
  marks: (data) => ({
    habits: data.habits.map((habit) => habit.id === "practice" ? { ...habit, checks: ["2026-12-28", "2026-12-29"], days: [1, 2, 3, 4, 5] } : habit.id === "read" ? { ...habit, target: 3 } : habit),
  }),
  aims: (data) => ({
    goals: [
      { ...data.goals[0]!, due: "2026-12-28", milestones: Array.from({ length: 8 }, (_, index) => ({ id: `s-${index}`, title: index === 3 ? words.trim().slice(0, 120) : `Step ${index + 1}`, done: index < 3 })) },
      { ...data.goals[1]!, title: words.repeat(2).slice(0, 140).trim(), ar: undefined, milestones: Array.from({ length: 5 }, (_, index) => ({ id: `l-${index}`, title: words.trim().slice(0, 120), done: index < 2 })) },
      { ...data.goals[2]!, id: "won", title: "Finish the course", ar: undefined, due: "2026-12-20", done: true },
      ...data.goals.slice(2),
    ],
  }),
  list: () => ({ planView: "list" }),
  loose: (data) => ({
    tasks: [...data.tasks, { id: "loose", title: "Call the photographer about the shoot next month", done: false, date: "2026-12-29", minutes: 10, priority: 2, category: "", repeat: "daily", parent: "intro" }],
  }),
  plain: (data) => look(data, { background: "plain" }),
  evening: (data) => look(data, { background: "evening" }),
  digital: (data) => look(data, { style: "digital" }),
  minimal: (data) => look(data, { style: "minimal" }),
  bar: (data) => look(data, { style: "bar" }),
  tint: (data) => look(data, { accent: "#9d3b68" }),
  queue: (data) => ({ tasks: data.tasks.map((task) => ({ ...task, queued: !task.done })) }),
  overdue: (data) => ({ tasks: data.tasks.map((task) => task.id === "images" ? { ...task, date: "2026-12-28" } : task) }),
  custom: () => ({ layouts: { desktop: [
    { id: "goals", hidden: false, large: true }, { id: "tasks", hidden: false, large: false }, { id: "timer", hidden: false, large: false },
    { id: "habits", hidden: false, large: false }, { id: "daily", hidden: false, large: false },
  ] } }),
  notimer: () => ({ layouts: { desktop: defaultLayout.map((item) => item.id === "timer" ? { ...item, hidden: true } : item) } }),
};

export function withState(data: Data, names: string[]): Data {
  const next = names.reduce((record, name) => {
    if (!changes[name]) throw new Error(`Unknown state ${name}`);
    return { ...record, ...changes[name](record) };
  }, data);
  return dataSchema.parse(next);
}

export const knows = (state: string) => state in changes;
