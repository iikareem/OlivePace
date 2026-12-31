import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, Minus, Pencil, Plus, Target } from "lucide-react";
import { goalProgress, goalTasks, habitDates, habitDone, localDay, nameOf, shiftDay,
  type Goal, type Habit, type Screen } from "../workspace/model";
import { habitPeriod, scheduled, weekFor } from "./progress";
import { HabitForm } from "./habit-editor";
import { GoalForm } from "./goal-editor";
import "./trackers.css";

function HabitCard({ screen, habit, edit, change }: {
  screen: Screen;
  habit: Habit;
  edit: () => void;
  change: (value: Habit) => void;
}) {
  const { t, locale, data, now } = screen;
  const day = localDay(now);
  const [browsing, setBrowsing] = useState<string>();
  const reference = browsing && browsing >= habit.since && browsing <= day ? browsing : day;
  const weekLocale = data.weekLocale ?? locale;
  const { first, until, period, target, requested, every } = habitPeriod(habit, reference, weekLocale);
  const completed = habitDates(data.history, habit);
  const count = [...completed].filter(d => d >= first && d < until).length;
  const rest = habit.rest.includes(day);
  const dateLabel = (date: string) => new Date(date + "T12:00").toLocaleDateString(locale, {
    month: "short", day: "numeric", year: date.slice(0, 4) === day.slice(0, 4) ? undefined : "numeric",
  });
  const label = period === "week" ? t("Weekly", "أسبوعي") : period === "month" ? t("Monthly", "شهري") :
    t("Every ", "كل ") + every!.toLocaleString(locale) + t(" days", " أيام");
  // Page through long custom intervals without rendering thousands of day controls.
  const long = period === "custom" && every! > 35;
  const page = long ? Math.floor((Date.parse(reference) - Date.parse(first)) / (28 * 86_400_000)) : 0;
  const from = shiftDay(first, page * 28);
  const pageEnd = long ? shiftDay(from, 28) : until;
  const to = until < pageEnd ? until : pageEnd;
  const dates: string[] = [];
  for (let d = from; d < to; d = shiftDay(d, 1)) dates.push(d);
  const offset = weekFor(from, weekLocale).indexOf(from);
  const previous = shiftDay(from, -1);
  const remaining = Math.max(0, target - count);
  return (
    <section className="op-panel habit-card">
      <div className="op-row justify-between">
        <h2>{nameOf(habit, locale)}</h2>
        <button className="icon-button" onClick={edit} aria-label={t("Edit habit", "عدّل العادة")}>
          <Pencil size={17} />
        </button>
      </div>
      <div className="op-actions justify-between habit-summary">
        <span>{label} · <bdi>{count.toLocaleString(locale)} / {target.toLocaleString(locale)}</bdi></span>
        <small>{!target ? t("No scheduled days", "مفيش أيام محددة") : remaining ?
          remaining.toLocaleString(locale) + t(" left", " فاضل") : t("Target reached", "وصلت للهدف")}</small>
      </div>
      {!!target && <progress value={Math.min(count, target)} max={target} aria-label={nameOf(habit, locale)} />}
      {target < requested && <small>{t("Adjusted for scheduled days", "حسب الأيام المحددة")}</small>}
      {long && <p className="meta"><bdi>{dateLabel(first)} – {dateLabel(shiftDay(until, -1))}</bdi></p>}
      <div className="op-row justify-between period-nav">
        <button className="icon-button" disabled={previous < habit.since}
          onClick={() => setBrowsing(previous)} aria-label={t("Earlier dates", "أيام قبل كده")}>
          <ChevronLeft size={18} className="rtl:rotate-180" />
        </button>
        <bdi>{dateLabel(from)} – {dateLabel(shiftDay(to, -1))}</bdi>
        <button className="icon-button" disabled={to > day}
          onClick={() => setBrowsing(to)} aria-label={t("Later dates", "أيام بعد كده")}>
          <ChevronRight size={18} className="rtl:rotate-180" />
        </button>
      </div>
      <div className="week-strip habit-week">
        {dates.map((date, index) => {
          const done = completed.has(date);
          const linked = data.history.some(i => i.day === date && i.habitIds?.includes(habit.id));
          const manual = habit.checks.includes(date);
          const canCheck = scheduled(habit, date);
          const d = new Date(date + "T12:00");
          const title = linked ? manual ?
            t("Focus and manual check-in. Remove manual check-in.", "تركيز وتسجيل يدوي. شيل التسجيل اليدوي.") :
            t("From focus. Add manual check-in.", "من التركيز. ضيف تسجيل يدوي.") :
            !canCheck ? t("Rest day", "يوم راحة") : "";
          return (
            <button key={date} type="button" title={title || dateLabel(date)}
              aria-pressed={done} aria-current={date === day ? "date" : undefined}
              disabled={date > day || (!canCheck && !done)}
              style={index === 0 ? { gridColumnStart: offset + 1 } : undefined}
              onClick={() => change({ ...habit, checks: manual ?
                habit.checks.filter(i => i !== date) : [...habit.checks, date] })}>
              <small>{d.toLocaleDateString(locale, { weekday: "narrow" })}</small>
              {done ? <Check size={17} /> : canCheck ? d.toLocaleDateString(locale, { day: "numeric" }) : <Minus size={16} />}
              <span className="sr-only">
                {d.toLocaleDateString(locale, { dateStyle: "full" })}{title && ", " + title}
              </span>
            </button>
          );
        })}
      </div>
      {day >= from && day < to ? (
        <button className="text-action" disabled={habitDone(data, habit, day)}
          onClick={() => change({ ...habit, rest: rest ? habit.rest.filter(i => i !== day) : [...habit.rest, day] })}>
          {rest ? t("Undo rest day", "إلغاء الراحة") : t("Rest today", "راحة النهارده")}
        </button>
      ) : (
        <button className="text-action" onClick={() => setBrowsing(undefined)}>{t("Back to today", "ارجع للنهارده")}</button>
      )}
    </section>
  );
}

export function Habits({ screen }: { screen: Screen }) {
  const { t, data, update, locale, now } = screen;
  const [edit, setEdit] = useState<Habit | null>(null);
  const archived = data.habits.filter(h => h.archived);
  const change = (habit: Habit) =>
    update({ habits: data.habits.map(item => item.id === habit.id ? habit : item) });
  return (
    <div className="op-stack">
      <div className="op-actions justify-end">
        <button className="op-primary add-habit" onClick={() => setEdit({
          id: crypto.randomUUID(), title: "", since: localDay(now), checks: [], target: 7, rest: [], days: [0,1,2,3,4,5,6],
        })}>
          <Plus size={18} />{t("Add habit", "ضيف عادة")}
        </button>
      </div>
      <div className="tracker-grid">
        {data.habits.filter(h => !h.archived).map(habit =>
          <HabitCard key={habit.id} screen={screen} habit={habit} edit={() => setEdit(habit)} change={change} />)}
      </div>
      {!!archived.length && (
        <details className="op-panel archived-habits">
          <summary className="cursor-pointer">{t("Archived habits", "العادات في الأرشيف")} · {archived.length}</summary>
          {archived.map(habit => (
            <div key={habit.id} className="op-actions justify-between mt-3">
              <bdi>{nameOf(habit, locale)}</bdi>
              <button
                className="op-secondary"
                aria-label={t("Restore habit", "رجّع العادة") + " · " + nameOf(habit, locale)}
                onClick={() => change({ ...habit, archived: false })}
              >
                {t("Restore habit", "رجّع العادة")}
              </button>
            </div>
          ))}
        </details>
      )}
      {edit && <HabitForm screen={screen} item={edit} close={() => setEdit(null)} />}
    </div>
  );
}


export function Goals({ screen }: { screen: Screen }) {
  const { data, update, t, locale } = screen;
  const [edit, setEdit] = useState<Goal | null>(null);
  const change = (goal: Goal) =>
    update({ goals: data.goals.map((item) => (item.id === goal.id ? goal : item)) });
  return (
    <div className="op-stack">
      <div className="op-actions justify-end">
        <button
          className="op-primary add-goal"
          onClick={() =>
            setEdit({ id: crypto.randomUUID(), title: "", due: "", done: false, milestones: [] })
          }
        >
          <Plus size={17} />
          {t("Add goal", "ضيف هدف")}
        </button>
      </div>
      <div className="tracker-grid">
        {data.goals.map((goal) => {
          const progress = goalProgress(data, goal);
          const linked = goalTasks(data, goal);
          return (
            <section className="op-panel" key={goal.id}>
              <div className="op-row justify-between">
                <Target size={22} />
                <h2 className="flex-1">{nameOf(goal, locale)}</h2>
                <button
                  className="icon-button"
                  aria-label={t("Edit goal", "عدّل الهدف")}
                  onClick={() => setEdit(goal)}
                >
                  <Pencil size={17} />
                </button>
              </div>
              <div className="op-row justify-between subtle">
                <span>{goal.due}</span>
                {Math.round(progress * 100)}%
              </div>
              <progress className="mb-4" value={progress} max={1} aria-label={nameOf(goal, locale)} />
              {goal.milestones.map((m) => (
                <div key={m.id} className="list-line">
                  <button
                    className="check-box"
                    role="checkbox"
                    aria-checked={m.done}
                    aria-label={m.title}
                    onClick={() =>
                      change({
                        ...goal,
                        milestones: goal.milestones.map((other) =>
                          other === m ? { ...m, done: !m.done } : other,
                        ),
                      })
                    }
                  >
                    <span>{m.done && <Check size={15} />}</span>
                  </button>
                  <div className="item-copy">{m.title}</div>
                </div>
              ))}
              {!!linked.length && (
                <button className="text-action" onClick={() => screen.go("plan")}>
                  {t("Linked tasks", "المهام المرتبطة")} · {linked.filter((i) => i.done).length}/
                  {linked.length}
                </button>
              )}
              {!linked.length && !goal.milestones.length && (
                <button className="text-action" onClick={() => change({ ...goal, done: !goal.done })}>
                  {goal.done ? t("Reopen goal", "افتح الهدف تاني") : t("Mark complete", "علّم إنه خلص")}
                </button>
              )}
            </section>
          );
        })}
      </div>
      {edit && <GoalForm screen={screen} item={edit} close={() => setEdit(null)} />}
    </div>
  );
}
