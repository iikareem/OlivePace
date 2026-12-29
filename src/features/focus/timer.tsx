import { currentTime } from "../sync/clock-source";
import { type CSSProperties, useState } from "react";
import { Check, Coffee, Pause, PictureInPicture2, Play, Plus, SlidersHorizontal } from "lucide-react";
import { Companion } from "../garden/garden";
import { ProfileEditor } from "./profile";
import { categoryLabel } from "../planning/category-controls";
import { tasksByCategory } from "../planning/categories";
import { Dialog } from "@/components/ui/dialog";
import { nameOf, timeOf, type Screen } from "../workspace/model";
import { changeTarget, digits, minute, pauseClock, readClock, resumeClock } from "./clock";
import { extend, finishFocus, overtime, startFocus, takeSuggestion } from "./actions";

export function Timer({ screen, large = false }: { screen: Screen; large?: boolean }) {
  const { data, update, now, t, locale } = screen;
  const { clock, selected, suggestion } = data;
  const profile = clock?.settings ?? data.oneOff ?? data.profile;
  const [compact, setCompact] = useState(false);
  const [preferences, showPreferences] = useState(false);
  const mode = clock?.mode ?? profile.mode;
  const rest = clock?.phase === "break";
  const [edit, setEdit] = useState<{ id: string; target: number } | null>(null);
  const stale = !!edit && (clock?.id !== edit.id || clock?.target !== edit.target);
  const state = clock ? readClock(clock, now) : null;
  const countdown = (mode === "pomodoro" && !clock?.overtime) || rest;
  const target = clock?.target ?? profile.duration * minute;
  const shown = state ? (state.remaining ?? state.elapsed) : countdown ? target : 0;
  const reached = state?.reached;
  const finishAt = state ? state.finishAt : countdown ? now + shown : null;
  const modes = {
    pomodoro: t("Pomodoro", "بومودورو"),
    stopwatch: t("Stopwatch", "ساعة إيقاف"),
    flowtime: t("Flowtime", "تدفّق"),
  };
  const active = tasksByCategory(data.tasks.filter((task) => task.id === selected || (!task.archived && !task.done)));
  const start = () => {
    const at = currentTime();
    if (!clock) update(startFocus(data, selected, at));
    else update({ clock: state?.running ? pauseClock(clock, at) : resumeClock(clock, at) });
  };
  const label =
    clock && clock.since === null
      ? t("Paused", "متوقّف مؤقتًا")
      : rest
        ? t("Break", "راحة")
        : clock?.overtime
          ? t("Overtime", "وقت إضافي")
          : t("Focus", "تركيز");
  const fraction = countdown ? Math.min(1, shown / target) : (shown % minute) / minute;
  const status = !clock
    ? t("Start focus", "ابدأ التركيز")
    : state?.running
      ? t("Pause", "وقّف مؤقتًا")
      : t("Resume", "كمّل");
  const close = () => setEdit(null);
  return (
    <div
      style={{ "--digit-tint": profile.accent || undefined } as CSSProperties}
      data-scene={profile.background}
      className={`timer-panel op-panel ${large ? "timer-large" : ""} ${compact ? "timer-compact" : ""}`}
    >
      <div className="op-row justify-between">
        <div className="op-tabs" role="group" aria-label={t("Timer mode", "طريقة التركيز")}>
          {(["pomodoro", "stopwatch", "flowtime"] as const).map((key) => (
            <button
              key={key}
              aria-pressed={mode === key}
              disabled={!!clock && mode !== key}
              onClick={() => {
                if (clock || mode === key) return;
                const changed = { ...profile, mode: key };
                update({
                  ...(data.oneOff ? { oneOff: changed } : { profile: changed }),
                  suggestion: 0,
                  breakProfile: undefined,
                });
              }}
            >
              {modes[key]}
            </button>
          ))}
        </div>
        <div className="timer-tools">
          <button className="icon-button" aria-label={t("Floating timer", "المؤقت العايم")}
            title={t("Floating timer", "المؤقت العايم")} onClick={screen.floatTimer}>
            <PictureInPicture2 size={19} />
          </button>
          <button
            className="icon-button"
            aria-label={t("Timer settings", "إعدادات المؤقت")}
            onClick={() =>
              clock?.target ? setEdit({ id: clock.id, target: clock.target }) : showPreferences(true)
            }
          >
            <SlidersHorizontal size={19} />
          </button>
        </div>
      </div>
      {reached && !rest && (
        <p className="subtle text-center">
          {t(
            "Choose another task to save this round and begin the next.",
            "اختار مهمة تانية عشان تحفظ الجولة وتبدأ اللي بعدها.",
          )}
        </p>
      )}
      {!rest && (
        <select
          className="task-picker"
          aria-label={t("Current task", "المهمة الحالية")}
          value={selected ?? ""}
          onChange={(e) => {
            const id = e.target.value || null;
            update(clock ? startFocus(data, id, currentTime()) : { selected: id });
          }}
        >
          <option value="">{t("Focus without a task", "ركّز من غير مهمة")}</option>
          {[...(data.categories ?? []), undefined].map((category) => {
            const tasks = active.get(category?.id ?? "");
            return tasks?.length ? <optgroup key={category?.id ?? ""} label={categoryLabel(t, category)}>
              {tasks.map((task) => <option key={task.id} value={task.id}>{nameOf(task, locale)}</option>)}
            </optgroup> : null;
          })}
        </select>
      )}
      <div className="dial" data-style={profile.style}>
        {profile.style === "circular" && (
          <svg viewBox="0 0 220 220" aria-hidden="true">
            <circle cx="110" cy="110" r="103" className="timer-track" />
            <circle
              cx="110"
              cy="110"
              r="103"
              className="timer-progress"
              pathLength="1"
              strokeDasharray={`${fraction} 1`}
              strokeLinecap="round"
              transform="rotate(-90 110 110)"
            />
          </svg>
        )}
        <span role="status" className="subtle">
          {reached ? t("Time’s up", "الوقت خلص") : label}
        </span>
        <bdi className={shown >= 3600000 ? "digits long" : "digits"} dir="ltr" role="timer">
          {digits(shown, countdown)}
        </bdi>
        {finishAt !== null && (
          <span className="subtle">
            {t("Ends at", "هيخلص")} <bdi>{timeOf(finishAt, locale)}</bdi>
          </span>
        )}
        {profile.style === "bar" && <progress value={fraction} max={1} aria-label={label} />}
      </div>
      <div className="op-actions justify-center">
        {!reached && (
          <button className="op-primary" onClick={start}>
            {state?.running ? (
              <Pause size={17} fill="currentColor" />
            ) : (
              <Play size={17} fill="currentColor" />
            )}
            {status}
          </button>
        )}
        {reached && !rest && (
          <button className="op-primary" onClick={() => update(finishFocus(data, currentTime(), true))}>
            <Coffee size={18} />
            {t("Start break", "ابدأ الراحة")}
          </button>
        )}
        {clock && (
          <button
            className={rest && reached ? "op-primary" : "op-secondary"}
            onClick={() => update(finishFocus(data, currentTime()))}
          >
            <Check size={17} />
            {rest
              ? reached
                ? t("End break", "انهي الراحة")
                : t("Skip break", "تخطّى الراحة")
              : t("Finish", "إنهاء")}
          </button>
        )}
        {clock && countdown && (
          <button className="op-secondary" onClick={() => update(extend(data, 5, currentTime()))}>
            <Plus size={15} />
            {t("5 min", "٥ دقايق")}
          </button>
        )}
        {reached && !rest && (
          <button className="text-action" onClick={() => update(overtime(data, currentTime()))}>
            {t("Start overtime", "ابدأ وقت إضافي")}
          </button>
        )}
      </div>
      {!clock && suggestion > 0 && (
        <div className="op-actions justify-center">
          <button className="text-action" onClick={() => update(takeSuggestion(data, currentTime()))}>
            <Coffee size={16} />
            {t("Take a break", "خد راحة")} · {suggestion} {t("min", "د")}
          </button>
          <button
            className="text-action"
            onClick={() => update({ suggestion: 0, breakProfile: undefined })}
          >
            {t("Skip", "تخطّى")}
          </button>
        </div>
      )}
      {!rest && mode === "pomodoro" && (
        <div className="op-row justify-center subtle">
          {t("Round", "جولة")} {(data.rounds % profile.rounds) + 1} / {profile.rounds}
          <span className="rounds" aria-hidden="true">
            {Array.from({ length: profile.rounds }, (_, i) => (
              <i key={i} data-done={i < data.rounds % profile.rounds} />
            ))}
          </span>
        </div>
      )}
      {!compact && data.rewards === "full" && <Companion screen={screen} small />}
      {large && (
        <div className="op-actions justify-center">
          <button className="text-action" onClick={() => showPreferences(true)}>
            {t("Profiles & appearance", "البروفايلات والشكل")}
          </button>
          <button className="text-action" aria-pressed={compact} onClick={() => setCompact(!compact)}>
            {compact ? t("Expand", "وسّع") : t("Compact", "مصغّر")}
          </button>
        </div>
      )}
      {preferences && <ProfileEditor screen={screen} close={() => showPreferences(false)} />}
      {edit && (
        <Dialog title={t("Timer settings", "إعدادات المؤقت")} closeLabel={t("Close", "اقفل")} close={close}>
          <form
            className="op-form"
            onSubmit={(e) => {
              e.preventDefault();
              const values = new FormData(e.currentTarget);
              if (stale) return;
              if (clock?.target)
                update({ clock: changeTarget(clock, Number(values.get("current")), currentTime()) });
              close();
            }}
          >
            {clock?.target && (
              <label>
                {t("Current timer length in minutes", "مدة المؤقت الحالي بالدقايق")}
                <input
                  type="number"
                  required
                  name="current"
                  min="1"
                  max="1440"
                  defaultValue={Math.ceil(clock.target / minute)}
                />
              </label>
            )}
            {stale && (
              <p role="alert">
                {t("The timer changed. Reopen its settings.", "المؤقت اتغيّر. افتح إعداداته تاني.")}
              </p>
            )}
            <button className="op-primary" disabled={stale}>
              {t("Save", "احفظ")}
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
