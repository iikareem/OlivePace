import { minute } from "../focus/clock";
import { emptyData, newTask, localDay, shiftDay, type Data } from "./model";

export function sampleData(now: number): Data {
  const today = localDay(now);
  const tasks = [
    {
      ...newTask("Write the project introduction", today),
      ar: "اكتب مقدمة المشروع",
      minutes: 25,
      category: "Portfolio",
      habits: ["practice"],
      goals: ["portfolio"],
      priority: 2,
      queued: true,
    },
    {
      ...newTask("Choose images for the case study", today),
      ar: "اختار صور لدراسة الحالة",
      minutes: 40,
      category: "Design",
      goals: ["portfolio"],
      priority: 1,
    },
    {
      ...newTask("Review this week’s notes", today),
      ar: "راجع ملاحظات الأسبوع",
      minutes: 15,
      category: "Learning",
    },
    {
      ...newTask("Outline the portfolio", today),
      ar: "جهّز خطة البورتفوليو",
      minutes: 20,
      category: "Portfolio",
      done: true,
      completed: today,
      goals: ["portfolio"],
    },
    {
      ...newTask("Organize the reading list", ""),
      ar: "رتّب قايمة القراية",
      minutes: 15,
      category: "Learning",
    },
    {
      ...newTask("Rehearse the presentation", shiftDay(today, 3)),
      ar: "اتدرّب على العرض",
      dueTime: "17:00",
      minutes: 30,
      category: "Portfolio",
    },
  ];
  const everyDay = { days: [0, 1, 2, 3, 4, 5, 6], rest: [], since: shiftDay(today, -7) };
  const finished = now - 15 * minute;
  return {
    ...emptyData(),
    tasks,
    selected: tasks[0]!.id,
    habits: [
      {
        ...everyDay,
        id: "practice",
        title: "Work on my portfolio",
        ar: "اشتغل على البورتفوليو",
        target: 3,
        checks: [shiftDay(today, -1)],
      },
      {
        ...everyDay,
        id: "read",
        title: "Read 10 pages",
        ar: "اقرأ ١٠ صفحات",
        target: 7,
        checks: [today, shiftDay(today, -2)],
      },
      {
        ...everyDay,
        id: "walk",
        title: "Take a walk",
        ar: "اتمشّى شوية",
        target: 5,
        checks: [shiftDay(today, -1), shiftDay(today, -2)],
      },
    ],
    goals: [
      {
        id: "portfolio",
        title: "Publish my portfolio",
        ar: "انشر البورتفوليو",
        due: shiftDay(today, 21),
        milestones: [],
        done: false,
      },
    ],
    history: [
      {
        id: "sample-session",
        mode: "stopwatch",
        day: localDay(finished - 1),
        activity: "Planning",
        finished,
        intervals: [
          { from: finished - 20 * minute, to: finished, taskId: tasks[3]!.id, category: "Portfolio" },
        ],
      },
    ],
  };
}
