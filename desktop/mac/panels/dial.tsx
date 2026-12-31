import { Actions } from "../companion-parts";
import { clockText, numerals } from "../text";
import { timerState } from "../timer-items";
import { Extend, Finish, Keep, Primary, Ring, labels, type TimerProps } from "./controls";
export function DialPanel(p: TimerProps) {
  const { view, today } = p;
  const { t, title, round, roundDone, reached, reachedLabel } = labels(p);
  const task = today?.record.tasks.find(task => task.id === today.selected);
  const category = today?.record.categories?.find(c => c.id === task?.categoryId)?.name ?? task?.category;
  return <>
    <div className="panel-face"><Ring view={view} size={184}/><div className="face-text">
      <span className="caption">{reached ? reachedLabel : view.status === "idle" ? t("Ready", "جاهز") : timerState(view)}</span>
      <div className="huge" data-long={(!reached && view.time.length > 5) || undefined} dir={reached ? undefined : "ltr"} role="timer">{reached ? numerals(t(`${view.worked} min`, `${view.worked} د`), view.locale) : view.time}</div>
      <span className="caption">{reached ? roundDone : view.status !== "paused" && view.timed && view.ends !== null ? `${t("Ends at", "هيخلص")} ${clockText(view.ends, view.locale)}` : ""}</span>
    </div></div>
    <b className="dial-title line1" dir="auto">{title}</b><span className="caption dial-sub">{[category, view.mode === "pomodoro" && round].filter(Boolean).join(" · ")}</span>
    <div className="round">{reached ? <Actions {...p}/> : <><Extend {...p}/><Primary {...p}/><Finish {...p}/></>}</div><Keep {...p}/>
  </>;
}
