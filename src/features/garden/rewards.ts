import { minute, totalTime } from "../focus/clock";
import { goalProgress, type Data } from "../workspace/model";
import { habitPeriod } from "../progress/progress";

export const rewardRules = {
  minute: 1,
  task: 10,
  habit: 10,
  weeklyHabit: 30,
  milestone: 50,
  goal: 100,
  review: 20,
  level: 500,
  coins: 10,
};
export const items = [
  { id: "clay", color: "#b75a3d", cost: 10, en: "Terracotta pot", ar: "قصريّة فخّار" },
  { id: "ocean", color: "#377a96", cost: 20, en: "Sea blue pot", ar: "قصريّة زرقا" },
  { id: "gold", color: "#c48b29", cost: 30, en: "Golden pot", ar: "قصريّة دهبي" },
];

export function companionMood(data: Data) {
  if (data.rewards === "off") return "hidden";
  if (data.rewards === "minimal") return "quiet";
  if (data.clock?.phase === "break") return "break";
  if (data.clock) return data.clock.since === null ? "paused" : "focus";
  const achieved =
    data.history.length ||
    data.tasks.some((task) => task.done) ||
    data.habits.some((h) => h.checks.length) ||
    data.goals.some((g) => g.done || g.milestones.some((m) => m.done));
  return achieved ? "achievement" : "quiet";
}

const dayMs = 86_400_000;
const ordinal = (ms: number) => Math.floor((ms - new Date(ms).getTimezoneOffset() * minute) / dayMs);

// Merge calendar ranges instead of iterating through every day in a long timer.
function longestRun(days: [number, number][]) {
  let longest = 0,
    first = 0,
    end = -Infinity;
  for (const [from, to] of days.sort(([a], [b]) => a - b)) {
    if (from > end + 1) first = from;
    end = Math.max(end, to);
    longest = Math.max(longest, end - first + 1);
  }
  return longest;
}

export function rewardsFor(data: Data, rules = rewardRules) {
  const days: [number, number][] = [];
  function addDay(day: string) {
    const n = Date.parse(day + "T00:00Z") / dayMs;
    days.push([n, n]);
  }
  const sessions = Array.from(new Map(data.history.map((s) => [s.id, s])).values());
  let active = 0,
    best = 0;
  for (const entry of sessions) {
    const duration = totalTime(entry.intervals);
    active += duration;
    best = Math.max(best, duration);
    for (const span of entry.intervals) {
      days.push([ordinal(span.from), ordinal(span.to - 1)]);
    }
  }
  const tasks = data.tasks.filter((t) => t.done);
  tasks.forEach((task) => {
    if (task.completed) addDay(task.completed);
  });
  let checkins = 0,
    weeks = 0;
  for (const habit of data.habits) {
    const dates = new Set([
      ...habit.checks,
      ...sessions.filter((s) => s.habitIds?.includes(habit.id)).map((s) => s.day),
    ]);
    checkins += dates.size;
    const totals = new Map<string, { days: number; target: number }>();
    for (const date of dates) {
      addDay(date);
      const { first, target } = habitPeriod(habit, date, data.weekLocale ?? "en");
      const total = totals.get(first) ?? { days: 0, target };
      total.days++;
      totals.set(first, total);
    }
    weeks += [...totals.values()].filter(t => t.target > 0 && t.days >= t.target).length;
  }
  const milestones = data.goals.flatMap((g) => g.milestones.filter((m) => m.done)).length;
  const goals = data.goals.filter((g) => goalProgress(data, g) === 1).length;
  const reviews = Object.keys(data.reviews).filter(
    (k) => k.startsWith("week-") && !k.endsWith("-next") && data.reviews[k]?.trim(),
  ).length;
  const minutes = Math.floor(active / minute);
  const xp =
    minutes * rules.minute +
    tasks.length * rules.task +
    checkins * rules.habit +
    weeks * rules.weeklyHabit +
    milestones * rules.milestone +
    goals * rules.goal +
    reviews * rules.review;
  const level = 1 + Math.floor(xp / rules.level);
  const coins = Math.max(
    0,
    (level - 1) * rules.coins -
      items.reduce((sum, i) => sum + (data.inventory.includes(i.id) ? i.cost : 0), 0),
  );
  const streak = longestRun(days);
  return { xp, level, coins, minutes, streak, best: Math.floor(best / minute), checkins, goals, weeks };
}

export function purchase(data: Data, id: string): Partial<Data> {
  const item = items.find((i) => i.id === id);
  if (!item || data.inventory.includes(id) || item.cost > rewardsFor(data).coins) return {};
  return { inventory: [...data.inventory, id], pot: id };
}
