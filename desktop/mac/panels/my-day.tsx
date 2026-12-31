import { CalendarDays, Check } from "lucide-react";
import { Actions } from "../companion-parts";
import { clockText, numerals } from "../text";
import { habitIcons } from "../smart/choices";
import { Keep, Primary, Ring, labels, type TimerProps } from "./controls";
import type { DayCheck } from "./day";

export function MyDay(p: TimerProps & { check?: (v: DayCheck) => void; waiting?: boolean; openToday?: () => void }) {
  const { view, today, act } = p;
  const { t, title, reached, reachedLabel, roundDone } = labels(p);
  const day = today?.day;
  const checked = (kind: DayCheck["kind"], id: string, done: boolean) => day && p.check?.({ kind, id, done, day: day.date });
  const completed = day?.habits.filter(h => h.done).length ?? 0;
  return <>
    <div className="row"><Ring view={view} size={34}/><div className="tx"><b className="panel-number">{reached ? reachedLabel : <bdi>{view.time}</bdi>}</b><div className="caption" dir="auto">{reached ? roundDone : title}</div></div>
      {!reached && <Primary {...p} text={view.status === "idle" ? t("Start", "ابدأ") : undefined}/>}
    </div>
    {reached && <><div className="row acts"><Actions {...p} wide/></div><Keep {...p}/></>}
    {day && <>
      {day.total > 0 ? <h4>{t("Today", "النهارده")} <span>{numerals(t(`${day.done} of ${day.total} done`, `خلصت ${day.done} من ${day.total}`), view.locale)}</span></h4> : <p className="empty-day">{t("Nothing planned for today", "مفيش حاجة مخططة للنهارده")}</p>}
      {day.tasks.map(task => <div key={task.id} className="row day-row" data-selected={task.id === today?.selected || undefined}>
        <button type="button" className="day-check" role="checkbox" aria-checked={task.done} aria-label={task.title} title={task.title} disabled={p.waiting} onClick={() => checked("task", task.id, !task.done)}>{task.done && <Check className="i"/>}</button>
        <button type="button" className="day-task" dir="auto" title={task.title} disabled={view.status !== "idle" || task.done} onClick={() => act({ type: "select", taskId: task.id })}>{task.title}</button>
        {task.color && <i className="day-dot" style={{ backgroundColor: task.color }}/>}<span className="caption">{task.detail}</span>
      </div>)}
      {day.more > 0 && <button type="button" className="keep" onClick={p.openToday}>{numerals(t(`${day.more} more`, `${day.more} كمان`), view.locale)}</button>}
      {day.habits.length > 0 && <><h4>{t("Habits", "العادات")} <span>{numerals(t(`${completed} of ${day.habits.length}`, `${completed} من ${day.habits.length}`), view.locale)}</span></h4>
        <div className="day-habits">{day.habits.map(h => {
          const Icon = habitIcons[h.icon]!;
          return <button type="button" key={h.id} role="checkbox" aria-checked={h.done} aria-label={h.title} title={h.title} disabled={p.waiting || h.linked} onClick={() => checked("habit", h.id, !h.done)}><Icon className="i"/></button>;
        })}</div></>}
      {day.next && <div className="row next-block"><CalendarDays className="i"/><span className="line1 sp" dir="auto">{day.next.title}</span><span className="caption">{clockText(day.next.from, view.locale)} – {clockText(day.next.to, view.locale)}</span></div>}
    </>}
  </>;
}
