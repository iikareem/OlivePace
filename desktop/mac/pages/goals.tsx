import type { MouseEvent } from "react";
import { Check, Ellipsis, Link, Plus } from "lucide-react";
import { goalProgress, goalTasks, localDay, nameOf, type Goal } from "@/features/workspace/model";
import type { Locale } from "@/lib/preferences";
import { useNativeMenu } from "../menus";
import { Dial } from "../parts/dial";
import { IconButton } from "../parts/icon-button";
import { Toolbar } from "../parts/toolbar";
import type { MacScreen } from "../shell";
import { countText, dateText, numerals, words } from "../text";

const mostSteps = 5;

function dueParts(due: string, today: string, locale: Locale) {
  const t = words(locale);
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  const count = countText(Math.abs(days), locale, ["day", "days"], ["يوم", "يومين", "أيام", "يوم"]);
  return {
    date: dateText(due, locale, Math.abs(days) < 300 ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" }),
    left: days === 0 ? t("today", "النهارده") : days > 0 ? t(`in ${count}`, `بعد ${count}`) : t(`${count} ago`, `من ${count}`),
    late: days < 0,
  };
}

export function Goals({ screen, title }: { screen: MacScreen; title: string }) {
  const { data, t, locale, now, update } = screen;
  const today = localDay(now);
  const { open } = useNativeMenu(screen);
  const save = (base: MacScreen, goal: Goal) => {
    const patch = { goals: base.data.goals.map((item) => (item.id === goal.id ? goal : item)) };
    const reached = (item: Goal) => goalProgress(base.data, item) === 1;
    // It moves down the page then, so say why.
    if (reached(goal) && !reached(base.data.goals.find((item) => item.id === goal.id)!)) base.commit(patch, t("Goal reached", "الهدف اتحقّق"));
    else update(patch);
  };
  const linkedTo = (goal: Goal) => goalTasks(data, goal);
  const edit = (goal: Goal) => screen.open({ kind: "goal", item: goal });
  const finishing = (goal: Goal) => goal.done ? t("Reopen goal", "افتح الهدف تاني") : t("Mark complete", "علّم إنه خلص");

  const menu = (event: MouseEvent, goal: Goal) => {
    const bare = !goal.milestones.length && !linkedTo(goal).length;
    open(event, [
      { id: "edit", label: t("Edit goal", "عدّل الهدف") },
      ...(linkedTo(goal).length ? [{ id: "plan", label: t("Linked tasks", "المهام المرتبطة") }] : []),
      ...(bare ? [{ id: "done", label: finishing(goal) }] : []),
    ], (id, latest) => {
      const item = latest.data.goals.find((other) => other.id === goal.id);
      if (!item) return;
      if (id === "edit") latest.open({ kind: "goal", item });
      if (id === "plan") latest.go("plan");
      if (id === "done") save(latest, { ...item, done: !goal.done });
    });
  };

  const row = (goal: Goal) => {
    const name = nameOf(goal, locale);
    const progress = goalProgress(data, goal);
    const linked = linkedTo(goal);
    const due = goal.due ? dueParts(goal.due, today, locale) : null;
    const steps = goal.milestones.map((step) => {
      const text = nameOf(step, locale);
      return (
        <div key={step.id} className={step.done ? "on" : undefined}>
          <button type="button" role="checkbox" aria-checked={step.done} className="step" title={text}
            onClick={() => save(screen, { ...goal, milestones: goal.milestones.map((other) => (other === step ? { ...step, done: !step.done } : other)) })}>
            <span className={`ck${step.done ? " on" : ""}`}>{step.done ? <Check className="i" /> : null}</span>
            <span className={`line3${step.done ? " sub" : ""}`} dir="auto">{text}</span>
          </button>
        </div>
      );
    });
    return (
      <section key={goal.id} className="goal" aria-labelledby={`goal-${goal.id}`} data-goal={goal.id} onContextMenu={(event) => menu(event, goal)}>
        <Dial size={104} stroke={6} fraction={progress}>
          <span className="pct num">{numerals(Math.round(progress * 100), locale)}<small>{t("%", "٪")}</small></span>
        </Dial>
        <div>
          <h2 id={`goal-${goal.id}`}><button type="button" className="line2" dir="auto" title={name} onClick={() => edit(goal)}>{name}</button></h2>
          <div className="sub when">
            {!due ? t("No target date", "من غير تاريخ هدف") : <>{due.date}{progress === 1 ? null : <>{" · "}<span className={due.late ? "late" : undefined}>{due.left}</span></>}</>}
          </div>
          {steps.length ? <div className={steps.length > mostSteps ? "checks" : "path"} role="group" aria-label={t("Milestones", "المراحل")}>{steps}</div> : null}
          {linked.length ? (
            <button type="button" className="btn g more" style={{ marginTop: steps.length ? 14 : 10 }} onClick={() => screen.go("plan")}>
              <Link className="i" />
              {numerals(t(`${linked.filter((task) => task.done).length} of ${linked.length} linked ${linked.length === 1 ? "task" : "tasks"} done`,
                `خلصت ${linked.filter((task) => task.done).length} من ${linked.length} من المهام المرتبطة`), locale)}
            </button>
          ) : null}
          {steps.length || linked.length ? null : (
            <div className="row bare">
              {goal.done ? null : (
                <button type="button" className="btn g more" onClick={() => edit(goal)}>
                  <Plus className="i" />{t("Link a task or add a milestone to track progress", "اربط مهمة أو ضيف مرحلة عشان تتابع التقدّم")}
                </button>
              )}
              <button type="button" className="btn g more" onClick={() => save(screen, { ...goal, done: !goal.done })}>{finishing(goal)}</button>
            </div>
          )}
        </div>
        <IconButton label={`${t("Goal options for", "اختيارات هدف")} ${name}`} onClick={(event) => menu(event, goal)}><Ellipsis className="i" /></IconButton>
      </section>
    );
  };

  const reached = data.goals.filter((goal) => goalProgress(data, goal) === 1);
  const ahead = data.goals.filter((goal) => !reached.includes(goal));
  return (
    <>
      <Toolbar title={title}>
        <button type="button" className="btn p" onClick={() => screen.add("goal")}><Plus className="i" />{t("New goal", "هدف جديد")}</button>
      </Toolbar>
      <div className="body" style={{ paddingTop: 0 }}>
        {data.goals.length ? null : (
          <p className="sub none">
            {t("No goals yet.", "لسه مفيش أهداف.")}
            <button type="button" className="btn g" onClick={() => screen.add("goal")}>{t("Add a goal", "ضيف هدف")}</button>
          </p>
        )}
        {ahead.map(row)}
        {reached.length ? <div className="sec reached"><h2>{t("Reached", "اتحقّقت")}</h2></div> : null}
        {reached.map(row)}
      </div>
    </>
  );
}
