import { dataSchema } from "@/features/data/schema";
import { emptyData, type Data } from "@/features/workspace/model";
import type { Locale } from "@/lib/preferences";

export const FIXTURE_NOW = Date.parse("2026-12-31T09:54:30+02:00");
const FIXTURE_ZONE = "Africa/Cairo";

const minute = 60_000;
const cat = {
  portfolio: "11111111-1111-4111-8111-111111111111",
  design: "22222222-2222-4222-8222-222222222222",
  learning: "33333333-3333-4333-8333-333333333333",
  admin: "44444444-4444-4444-8444-444444444444",
};
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+02:00`);

function session(
  id: string,
  day: string,
  from: string,
  minutes: number,
  taskId: string | null,
  category: string,
  categoryId: string,
  rating: number,
  habitIds?: string[],
) {
  const start = at(day, from);
  const end = start + minutes * minute;
  return {
    id,
    mode: "pomodoro" as const,
    day,
    finished: end,
    rating,
    habitIds,
    intervals: [{ from: start, to: end, taskId, category, categoryId }],
  };
}

export function fixture(locale: Locale): Data {
  const ar = locale === "ar-EG";
  const data: Data = {
    ...emptyData(),
    language: locale,
    theme: "light",
    palette: "classic",
    zone: FIXTURE_ZONE,
    weekLocale: "en",
    daily: 90,
    rewards: "full",
    companion: "Oli",
    inventory: ["clay", "ocean"],
    pot: "clay",
    notifications: true,
    home: "today",
    planView: "categories",
    profile: { ...emptyData().profile, background: "morning" },
    categories: [
      { id: cat.portfolio, name: "Portfolio", color: "#38866f", icon: "folder", createdAt: at("2026-12-01", "09:00"), updatedAt: at("2026-12-01", "09:00"), status: "active" },
      { id: cat.design, name: "Design", color: "#5476c4", icon: "palette", createdAt: at("2026-12-01", "09:00"), updatedAt: at("2026-12-01", "09:00"), status: "active" },
      { id: cat.learning, name: "Learning", color: "#b77b33", icon: "book", createdAt: at("2026-12-01", "09:00"), updatedAt: at("2026-12-01", "09:00"), status: "active" },
      { id: cat.admin, name: "Admin", color: "#9468bf", icon: "briefcase", createdAt: at("2026-12-01", "09:00"), updatedAt: at("2026-12-01", "09:00"), status: "active" },
    ],
    tasks: [
      { id: "intro", title: "Write the project introduction", ar: "اكتب مقدمة المشروع", done: false, date: "2026-12-31", dueTime: "11:00", minutes: 25, priority: 2, category: "Portfolio", categoryId: cat.portfolio, queued: true, goals: ["portfolio"] },
      { id: "images", title: "Choose images for the case study", ar: "اختار صور لدراسة الحالة", done: false, date: "2026-12-31", dueTime: "15:00", minutes: 40, priority: 1, category: "Design", categoryId: cat.design, goals: ["portfolio"] },
      { id: "notes", title: "Review this week’s notes", ar: "راجع ملاحظات الأسبوع", done: false, date: "2026-12-31", dueTime: "18:00", minutes: 15, priority: 0, category: "Learning", categoryId: cat.learning, repeat: "weekly" },
      { id: "outline", title: "Outline the portfolio", ar: "جهّز خطة البورتفوليو", done: true, date: "2026-12-31", minutes: 20, priority: 0, category: "Portfolio", categoryId: cat.portfolio, completed: "2026-12-31", completedCategoryId: cat.portfolio, goals: ["portfolio"] },
      { id: "draft", title: "Draft the cover layout", ar: "جهّز تخطيط الغلاف", done: false, date: "2027-01-02", minutes: 60, priority: 0, category: "Design", categoryId: cat.design },
    ],
    selected: "intro",
    habits: [
      { id: "practice", title: "Work on my portfolio", ar: "اشتغل على البورتفوليو", days: [0, 1, 2, 3, 4, 5, 6], target: 3, checks: [], rest: [], since: "2026-12-01" },
      { id: "read", title: "Read 10 pages", ar: "اقرأ ١٠ صفحات", days: [0, 1, 2, 3, 4, 5, 6], target: 7, checks: ["2026-12-27", "2026-12-28", "2026-12-30", "2026-12-31"], rest: [], since: "2026-12-01" },
      { id: "walk", title: "Take a walk", ar: "اتمشّى شوية", days: [0, 1, 2, 3, 4, 5, 6], target: 5, checks: ["2026-12-28", "2026-12-30"], rest: ["2026-12-29"], since: "2026-12-01" },
      { id: "typing", title: "Practice typing", ar: "اتدرّب على الكتابة", days: [0, 1, 2, 3, 4, 5, 6], target: 4, checks: ["2026-12-27", "2026-12-30"], rest: ["2026-12-28", "2026-12-31"], since: "2026-12-01" },
      { id: "old-a", title: "Stretch", ar: "اتمطّط", days: [1, 3, 5], target: 3, checks: [], rest: [], since: "2026-11-01", archived: true },
      { id: "old-b", title: "Drink water", ar: "اشرب مياه", days: [0, 1, 2, 3, 4, 5, 6], target: 7, checks: [], rest: [], since: "2026-11-01", archived: true },
    ],
    goals: [
      {
        id: "portfolio", title: "Publish my portfolio", ar: "انشر البورتفوليو", due: "2027-01-21", done: false,
        milestones: [
          { id: "m1", title: "Choose the projects", ar: "اختار المشاريع", done: true },
          { id: "m2", title: "Write the case study", ar: "اكتب دراسة الحالة", done: true },
          { id: "m3", title: "Design the pages", ar: "صمّم الصفحات", done: false },
          { id: "m4", title: "Put it online", ar: "انشره", done: false },
        ],
      },
      {
        id: "books", title: "Read six books this winter", ar: "اقرأ ست كتب الشتا ده", due: "2027-03-20", done: false,
        milestones: [
          { id: "b1", title: "Two books", ar: "كتابين", done: true },
          { id: "b2", title: "Four books", ar: "أربع كتب", done: false },
          { id: "b3", title: "Six books", ar: "ست كتب", done: false },
        ],
      },
      { id: "typing-goal", title: "Learn touch typing", ar: "اتعلّم الكتابة من غير ما تبص", due: "", done: false, milestones: [] },
    ],
    inbox: [{ id: "idea-1", title: "Collect feedback on the first draft", ar: "اجمع ملاحظات على المسودة الأولى" }],
    blocks: [
      { id: "block-intro", title: "Project introduction", from: at("2026-12-31", "10:00"), to: at("2026-12-31", "10:55"), taskId: "intro" },
      { id: "block-images", title: "Case study images", from: at("2026-12-31", "14:00"), to: at("2026-12-31", "15:00"), taskId: "images" },
      { id: "block-notes", title: "Weekly notes", from: at("2026-12-31", "17:00"), to: at("2026-12-31", "17:30"), taskId: "notes" },
    ],
    reviews: {
      "week-2026-12-27": "Starting before I open messages.",
      "week-2026-12-27-next": "Keep the first hour for the case study.",
    },
    history: [
      session("s-today", "2026-12-31", "09:20", 21, "outline", "Portfolio", cat.portfolio, 4),
      session("s-wed-1", "2026-12-30", "09:00", 70, "intro", "Portfolio", cat.portfolio, 5, ["practice"]),
      session("s-wed-2", "2026-12-30", "14:10", 40, "images", "Design", cat.design, 4),
      session("s-tue", "2026-12-29", "09:00", 60, "images", "Design", cat.design, 4),
      session("s-mon-1", "2026-12-28", "08:00", 75, "intro", "Portfolio", cat.portfolio, 4, ["practice"]),
      session("s-mon-2", "2026-12-28", "14:00", 20, "notes", "Learning", cat.learning, 4),
      session("s-sun", "2026-12-27", "10:00", 35, "notes", "Learning", cat.learning, 4),
      session("s-sat", "2026-12-26", "09:00", 30, "outline", "Portfolio", cat.portfolio, 4),
      session("s-fri", "2026-12-25", "09:00", 25, "images", "Design", cat.design, 4),
      session("s-thu", "2026-12-24", "09:00", 25, "notes", "Learning", cat.learning, 4),
      session("s-wed0", "2026-12-23", "09:00", 25, "intro", "Portfolio", cat.portfolio, 4),
      session("s-admin-1", "2026-12-22", "11:00", 12, null, "Admin", cat.admin, 3),
      session("s-admin-2", "2026-12-21", "11:00", 12, null, "Admin", cat.admin, 4),
      session("s-old", "2026-12-20", "11:00", 10, "outline", "Portfolio", cat.portfolio, 4),
    ],
    clock: {
      id: "clock-now",
      mode: "pomodoro",
      phase: "focus",
      started: FIXTURE_NOW - 3.5 * minute,
      since: FIXTURE_NOW - 3.5 * minute,
      target: 25 * minute,
      taskId: "intro",
      intervals: [],
      category: "Portfolio",
      categoryId: cat.portfolio,
      settings: { ...emptyData().profile, background: "morning" },
    },
    rounds: 0,
  };
  if (ar) {
    data.theme = "light";
  }
  return dataSchema.parse(data);
}
