import type { MouseEvent } from "react";
import { X } from "lucide-react";
import type { Display, TimerCommand, TimerView } from "@/features/focus/companion-window";
import type { Companion } from "./companion";
import { Actions, mainAction } from "./companion-parts";
import { Dial } from "./parts/dial";
import { Meter } from "./parts/meter";
import { clockText, words } from "./text";
import { timerItems, timerState } from "./timer-items";

export function Floating({ view, display, act, change, companion }: {
  view: TimerView;
  display: Display;
  act: (value: TimerCommand) => void;
  change: (value: Display) => void;
  companion?: Companion;
}) {
  const { locale, status, timed } = view;
  const t = words(locale);
  const rest = view.phase === "break";
  const reached = status === "reached";
  const state = timerState(view);
  const task = view.task || (rest ? t("Take a breath", "خد نَفَس") : t("Focus without a task", "ركّز من غير مهمة"));
  const main = mainAction(view);
  const shut = t("Close floating timer", "اقفل المؤقت العايم");
  const menu = async (event: MouseEvent) => {
    event.preventDefault();
    const line = { id: "", label: "", separator: true };
    const sizes = [["minimal", t("Minimal", "بسيط")], ["compact", t("Compact", "مصغّر")], ["expanded", t("Expanded", "موسّع")]] as const;
    const id = await companion?.popup([
      ...timerItems(view),
      line,
      ...sizes.map(([size, label]) => ({ id: size, label, checked: size === display })),
      line,
      { id: "open", label: t("Open OlivePace", "افتح أوليف بيس") },
      { id: "close", label: shut },
    ]).catch(() => null);
    if (!id) return;
    const size = sizes.find(([name]) => name === id);
    if (size) change(size[0]);
    else if (id === "open") companion?.open();
    else if (id === "close") companion?.close();
    else act(id as TimerCommand);
  };
  // The whole window moves it, except the buttons.
  const drag = (event: MouseEvent) => {
    if (event.button === 0 && !event.ctrlKey && event.target instanceof Element && !event.target.closest("button")) companion?.drag();
  };
  const dial = (size: number) => (
    <Dial size={size} stroke={4} fraction={status === "idle" ? null : reached ? 1 : timed ? 1 - view.progress : view.progress} paused={status === "paused"}
      turn={timed ? undefined : Math.floor(view.ms / 60_000)} />
  );
  const digits = (
    <span className="big" dir="ltr" role="timer" data-long={view.ms >= 3_600_000 || undefined} style={{ color: view.accent || undefined }}>{view.time}</span>
  );
  return (
    <main className="fl" data-display={display} aria-label={t("Floating timer", "المؤقت العايم")} onMouseDown={drag} onContextMenu={(event) => { void menu(event); }}>
      {display === "minimal" ? <>{dial(34)}{digits}<span className="spoken" role="status">{state}</span></> : null}
      {display === "compact" ? (
        <>
          {dial(60)}
          <div className="tx">
            {digits}
            <div className="cap line1" dir="auto" role="status">{status === "running" || status === "idle" ? task : state}</div>
          </div>
          <button type="button" className="rd" title={main.label} aria-label={main.label} onClick={() => act(main.value)}>{main.icon}</button>
        </>
      ) : null}
      {display === "expanded" ? (
        <>
          <div className="row cap">
            <span role="status">{state}</span>
            <span className="sp" />
            {view.ends === null ? null : <span>{t("Ends at", "هيخلص")} {clockText(view.ends, locale)}</span>}
          </div>
          {digits}
          <div className="name line1" dir="auto">{task}</div>
          <Meter value={reached ? 1 : view.progress} max={1} label={timed ? t("Session progress", "تقدّم الجلسة") : t("Current minute", "الدقيقة الحالية")} />
          <div className="row"><Actions view={view} act={act} /></div>
        </>
      ) : null}
      {/* Always there: a window behind another app does not notice the pointer over it. */}
      <button type="button" className="shut" title={shut} aria-label={shut} onClick={() => companion?.close()}><X className="i" /></button>
    </main>
  );
}
