import { useDraft } from "../workspace/use-draft";
import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, Minus, Pencil, Plus, Target, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import {
  goalProgress,
  habitDone,
  localDay,
  nameOf,
  shiftDay,
  type Goal,
  type Habit,
  type Screen,
} from "../workspace/model";
import { linkTasks, scheduled, weekFor } from "./progress";

function Links({ screen, id, kind }: { screen: Screen; id: string; kind: "habits" | "goals" }) {
  const { t, locale, data } = screen;
  return (
    <fieldset>
      <legend>{t("Linked tasks", "المهام المرتبطة")}</legend>
      {data.tasks
        .filter((i) => !i.archived)
        .map((task) => (
          <label className="inline-check" key={task.id}>
            <input type="checkbox" value={task.id} name="links" defaultChecked={task[kind]?.includes(id)} />
            {nameOf(task, locale)}
          </label>
        ))}
    </fieldset>
  );
}

function HabitForm({ screen, item, close }: { screen: Screen; item: Habit; close: () => void }) {
  const { data, update, locale, t } = screen;
  const [error, setError] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const { existing, merge, canRemove, conflict } = useDraft(item, data.habits, t);
  const [openedTasks] = useState(data.tasks);
  return (
    <Dialog
      title={existing ? t("Edit habit", "عدّل العادة") : t("Add habit", "ضيف عادة")}
      close={close}
      closeLabel={t("Close", "اقفل")}
    >
      <form
        className="op-form"
        onChange={() => setConfirmArchive(false)}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const title = String(f.get("title")).trim();
          const days = f.getAll("days").map(Number);
          const target = Number(f.get("target"));
          if (!title || !days.length || target > days.length) return setError(true);
          const habit = merge({
            ...item,
            ...(title !== nameOf(item, locale) ? { title, ar: undefined } : {}),
            days,
            target,
          });
          if (!habit) return;
          update({
            habits: existing
              ? data.habits.map((h) => (h.id === item.id ? habit : h))
              : [...data.habits, habit],
            tasks: linkTasks(data.tasks, "habits", item.id, f.getAll("links"), openedTasks),
          });
          close();
        }}
      >
        <label>
          {t("Habit name", "اسم العادة")}
          <input name="title" maxLength={120} required defaultValue={nameOf(item, locale)} />
        </label>
        <label>
          {t("Days per week", "أيام في الأسبوع")}
          <input type="number" required min={1} max={7} name="target" defaultValue={item.target} />
        </label>
        <fieldset>
          <legend>{t("Scheduled days", "الأيام المحددة")}</legend>
          <div className="form-grid">
            {weekFor(item.since, locale).map((date) => {
              const d = new Date(date + "T12:00");
              return (
                <label className="inline-check" key={date}>
                  <input
                    name="days"
                    defaultChecked={item.days.includes(d.getDay())}
                    type="checkbox"
                    value={d.getDay()}
                  />
                  {d.toLocaleDateString(locale, { weekday: "long" })}
                </label>
              );
            })}
          </div>
        </fieldset>
        <Links screen={screen} id={item.id} kind="habits" />
        {conflict}
        {error && (
          <p role="alert">
            {t(
              "Enter a name and select enough days to meet your target.",
              "اكتب اسم واختار أيام كفاية للهدف.",
            )}
          </p>
        )}
        {confirmArchive && (
          <p className="subtle" role="status">
            {t(
              "This pauses new check-ins. Your history and task links stay available when you restore the habit.",
              "هنوقّف التسجيلات الجديدة. السجل والمهام المرتبطة هيفضلوا موجودين لما ترجّع العادة.",
            )}
          </p>
        )}
        <div className="op-actions">
          <button className="op-primary">{t("Save habit", "احفظ العادة")}</button>
          {existing && (
            <button
              type="button"
              className="text-action danger"
              onClick={() => {
                if (!confirmArchive) return setConfirmArchive(true);
                if (!canRemove()) return;
                update({
                  habits: data.habits.map((h) => (h.id === item.id ? { ...h, archived: true } : h)),
                });
                close();
              }}
            >
              {confirmArchive ? t("Confirm archive", "أكّد الأرشفة") : t("Archive", "أرشفة")}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function Habits({ screen }: { screen: Screen }) {
  const { t, data, update, locale, now } = screen;
  const day = localDay(now);
  const [offset, setOffset] = useState(0);
  const week = weekFor(shiftDay(day, offset), data.weekLocale ?? locale);
  const [edit, setEdit] = useState<Habit | null>(null);
  const archived = data.habits.filter(h => h.archived);
  const dateLabel = (date: string) =>
    new Date(date + "T12:00").toLocaleDateString(locale, { month: "short", day: "numeric" });
  const change = (habit: Habit) =>
    update({ habits: data.habits.map((item) => (item.id === habit.id ? habit : item)) });
  return (
    <div className="op-stack">
      <div className="op-actions justify-between">
        <div className="op-row">
          <button
            className="icon-button"
            aria-label={t("Previous week", "الأسبوع اللي فات")}
            onClick={() => setOffset(offset - 7)}
          >
            <ChevronLeft className="rtl:rotate-180" />
          </button>
          <bdi>
            {dateLabel(week[0]!)} – {dateLabel(week[6]!)}
          </bdi>
          <button
            disabled={offset === 0}
            className="icon-button"
            aria-label={t("Next week", "الأسبوع الجاي")}
            onClick={() => setOffset(offset + 7)}
          >
            <ChevronRight className="rtl:rotate-180" />
          </button>
        </div>
        <button
          className="op-primary"
          onClick={() =>
            setEdit({
              id: crypto.randomUUID(),
              title: "",
              since: day,
              checks: [],
              target: 7,
              rest: [],
              days: [0, 1, 2, 3, 4, 5, 6],
            })
          }
        >
          <Plus size={18} />
          {t("Add habit", "ضيف عادة")}
        </button>
      </div>
      <div className="tracker-grid">
        {data.habits
          .filter((h) => !h.archived)
          .map((habit) => {
            const count = week.filter((d) => habitDone(data, habit, d)).length;
            const rest = habit.rest.includes(day);
            return (
              <section className="op-panel" key={habit.id}>
                <div className="op-row justify-between">
                  <h2>{nameOf(habit, locale)}</h2>
                  <button
                    className="icon-button"
                    onClick={() => setEdit(habit)}
                    aria-label={t("Edit habit", "عدّل العادة")}
                  >
                    <Pencil size={17} />
                  </button>
                </div>
                <p className="subtle">
                  {count} / {habit.target} {t("days this week", "أيام في الأسبوع")}
                </p>
                <div className="week-strip habit-week">
                  {week.map((date) => {
                    const done = habitDone(data, habit, date);
                    const linked = data.history.some(
                      (i) => i.day === date && i.habitIds?.includes(habit.id),
                    );
                    const manual = habit.checks.includes(date);
                    const canCheck = scheduled(habit, date);
                    const d = new Date(date + "T12:00");
                    const weekday = d.toLocaleDateString(locale, { weekday: "narrow" });
                    const number = d.toLocaleDateString(locale, { day: "numeric" });
                    const month = d.toLocaleDateString(locale, { month: "long", year: "numeric" });
                    const title = linked
                      ? manual
                        ? t(
                            "Focus and manual check-in. Remove manual check-in.",
                            "تركيز وتسجيل يدوي. شيل التسجيل اليدوي.",
                          )
                        : t("From focus. Add manual check-in.", "من التركيز. ضيف تسجيل يدوي.")
                      : !canCheck
                        ? t("Rest day", "يوم راحة")
                        : dateLabel(date);
                    return (
                      <button
                        key={date}
                        title={title}
                        aria-pressed={done}
                        disabled={date > day || (!canCheck && !done)}
                        onClick={() =>
                          change({
                            ...habit,
                            checks: manual
                              ? habit.checks.filter((i) => i !== date)
                              : [...habit.checks, date],
                          })
                        }
                      >
                        <small>{weekday} </small>
                        {done ? (
                          <Check size={18} />
                        ) : canCheck ? (
                          number
                        ) : (
                          <Minus size={16} />
                        )}
                        <span className="sr-only">
                          {done || !canCheck ? number : ""} {month}
                          {linked || !canCheck ? ", " + title : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {offset === 0 && (
                  <button
                    className="text-action"
                    disabled={habitDone(data, habit, day)}
                    onClick={() =>
                      change({
                        ...habit,
                        rest: rest ? habit.rest.filter((i) => i !== day) : [...habit.rest, day],
                      })
                    }
                  >
                    {rest ? t("Undo rest day", "إلغاء الراحة") : t("Rest today", "راحة النهارده")}
                  </button>
                )}
              </section>
            );
          })}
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

function GoalForm({ screen, item, close }: { screen: Screen; item: Goal; close: () => void }) {
  const { data, update, t, locale } = screen;
  const { existing, merge, conflict } = useDraft(item, data.goals, t);
  const [openedTasks] = useState(data.tasks);
  const [milestones, setMilestones] = useState(item.milestones);
  return (
    <Dialog
      title={existing ? t("Edit goal", "عدّل الهدف") : t("Add goal", "ضيف هدف")}
      close={close}
      closeLabel={t("Close", "اقفل")}
    >
      <form
        className="op-form"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const title = String(f.get("title")).trim();
          if (!title) return;
          const next = merge({
            ...item,
            ...(title !== nameOf(item, locale) ? { title, ar: undefined } : {}),
            due: String(f.get("due")),
            milestones: milestones.filter((m) => m.title.trim()),
          });
          if (!next) return;
          update({
            goals: existing ? data.goals.map((g) => (g.id === item.id ? next : g)) : [...data.goals, next],
            tasks: linkTasks(data.tasks, "goals", item.id, f.getAll("links"), openedTasks),
          });
          close();
        }}
      >
        <label>
          {t("Goal name", "اسم الهدف")}
          <input maxLength={140} required name="title" defaultValue={nameOf(item, locale)} />
        </label>
        <label>
          {t("Target date", "تاريخ الهدف")}
          <input name="due" type="date" min="1900-01-01" max="9998-12-31" defaultValue={item.due} />
        </label>
        {milestones.map((m) => (
          <div className="op-row" key={m.id}>
            <input
              aria-label={t("Milestone", "مرحلة")}
              maxLength={120}
              required
              value={m.title}
              onChange={(e) =>
                setMilestones(
                  milestones.map((other) => (other === m ? { ...m, title: e.target.value } : other)),
                )
              }
            />
            <button
              className="icon-button"
              type="button"
              aria-label={t("Remove milestone", "امسح المرحلة")}
              onClick={() => setMilestones(milestones.filter((other) => other !== m))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button
          className="op-secondary"
          type="button"
          onClick={() =>
            setMilestones([...milestones, { id: crypto.randomUUID(), title: "", done: false }])
          }
        >
          <Plus size={17} />
          {t("Add milestone", "ضيف مرحلة")}
        </button>
        <Links screen={screen} id={item.id} kind="goals" />
        {conflict}
        <button className="op-primary">{t("Save goal", "احفظ الهدف")}</button>
      </form>
    </Dialog>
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
          className="op-primary"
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
          const linked = data.tasks.filter((i) => (!i.archived || i.done) && i.goals?.includes(goal.id));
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
