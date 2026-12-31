import { Actions, mainAction } from "../companion-parts";
import { timerState } from "../timer-items";
import { Pips } from "../parts/pips";
import { Extend, Finish, Primary, labels, type TimerProps } from "./controls";

export function Scenery(p: TimerProps) {
  const { view, today } = p;
  const { t, title, reachedLabel, reached, spent } = labels(p);
  return <div className="painting" data-scene={today?.scene ?? "plain"}>
    <div className="row"><b>{reached ? reachedLabel : view.status === "idle" ? t("Ready to focus", "جاهز للتركيز") : timerState(view)}</b><span className="sp"/>
      {view.mode === "pomodoro" && view.phase !== "break" && <Pips locale={view.locale} done={view.round} rounds={view.rounds} fraction={view.progress}/>}
    </div>
    {reached ? <div className="say">{view.phase === "break" ? reachedLabel : t(`${spent} done`, `خلصت ${spent}`)}</div> : <div className="huge" dir="ltr" role="timer">{view.time}</div>}
    <div className="caption scene-task" dir="auto" title={title}>{title}</div>
    <div className="glass">{reached ? <Actions {...p}/> : <><Extend {...p}/><Primary {...p} text={mainAction(view).label}/><Finish {...p}/></>}</div>
  </div>;
}
