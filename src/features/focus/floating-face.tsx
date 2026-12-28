import { Check, GripVertical, Pause, Play, X } from "lucide-react";
import type { CSSProperties, PointerEventHandler } from "react";
import { type Display, type TimerCommand, type TimerView } from "./companion-window";
import "./floating.css";

type Props = {
  view: TimerView;
  display: Display;
  change: (value: Display) => void;
  action: (value: TimerCommand) => void;
  close: () => void;
  drag?: PointerEventHandler<HTMLButtonElement>;
};

export function FloatingFace({ view, display, change, action, close, drag }: Props) {
  const t = (en: string, ar: string) => view.locale === "en" ? en : ar;
  const { status, phase, time, progress, task } = view;
  const running = status === "running";
  const idle = status === "idle";
  const main = running ? t("Pause", "وقّف مؤقتًا") : idle ? t("Start focus", "ابدأ التركيز") : t("Resume", "كمّل");
  const label = status === "reached" ? t("Time’s up", "الوقت خلص")
    : status === "paused" ? t("Paused", "متوقّف مؤقتًا")
    : phase === "break" ? t("Break", "راحة")
    : view.mode === "stopwatch" ? t("Stopwatch", "ساعة إيقاف")
    : view.mode === "flowtime" ? t("Flowtime", "تدفّق") : t("Pomodoro", "بومودورو");
  const finish = phase === "break" ? t("End break", "انهي الراحة") : t("Finish", "إنهاء");
  const exit = t("Close floating timer", "اقفل المؤقت العايم");
  return (
    <section className="float-face" aria-label={t("Floating timer", "المؤقت العايم")}
      style={{ "--progress-color": view.accent || "var(--color-primary)" } as CSSProperties}
      data-display={display}>
      {display === "expanded" && (
        <div className="float-detail">
          <small>{label}</small>
          <strong dir="auto">{task || (phase === "break" ? t("Take a breath", "خد نَفَس") : t("Focus without a task", "ركّز من غير مهمة"))}</strong>
        </div>
      )}
      <bdi role="timer" dir="ltr" data-hours={time.length > 5}>{time}</bdi>
      {display !== "minimal" && (
        <progress max={1} value={progress} aria-label={view.timed
          ? t("Session progress", "تقدّم الجلسة") : t("Current minute", "الدقيقة الحالية")} />
      )}
      <div className="float-controls">
        {drag && (
          <button type="button" className="float-grip" onPointerDown={drag}
            aria-label={t("Move floating timer", "حرّك المؤقت العايم")}
            onKeyDown={(event) => {
              if (!event.key.startsWith("Arrow")) return;
              event.preventDefault();
              const panel = event.currentTarget.closest<HTMLElement>(".float-panel")!;
              const dx = event.key === "ArrowRight" ? 20 : event.key === "ArrowLeft" ? -20 : 0;
              const dy = event.key === "ArrowDown" ? 20 : event.key === "ArrowUp" ? -20 : 0;
              positionPanel(panel, panel.offsetLeft + dx, panel.offsetTop + dy);
            }}>
            <GripVertical size={16} />
          </button>
        )}
        <select aria-label={t("Floating display", "شكل المؤقت العايم")} value={display}
          onChange={(event) => change(event.target.value as Display)}>
          <option value="minimal">{t("Minimal", "بسيط")}</option>
          <option value="compact">{t("Compact", "مصغّر")}</option>
          <option value="expanded">{t("Expanded", "موسّع")}</option>
        </select>
        {status !== "reached" && (
          <button type="button" className="float-toggle" title={main} aria-label={main}
            onClick={() => action(running ? "pause" : idle ? "start" : "resume")}>
            {running ? <Pause size={16} /> : <Play size={16} />}
          </button>
        )}
        {!idle && (
          <button type="button" title={finish} aria-label={finish} onClick={() => action("finish")}>
            <Check size={18} />
          </button>
        )}
        <button type="button" title={exit} aria-label={exit} onClick={close}><X size={17} /></button>
      </div>
    </section>
  );
}

export function positionPanel(panel: HTMLElement, left: number, top: number) {
  panel.style.left = Math.max(0, Math.min(left, window.innerWidth - panel.offsetWidth)) + "px";
  panel.style.top = Math.max(0, Math.min(top, window.innerHeight - panel.offsetHeight)) + "px";
}
