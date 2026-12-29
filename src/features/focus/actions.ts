import {
  breakKind,
  breakMinutes,
  changeTarget,
  createClock,
  pauseClock,
  readClock,
  resumeClock,
  switchTask,
  totalTime,
} from "./clock";
import { type Data, entryFrom } from "../workspace/model";

export function startFocus(data: Data, id: string | null, now: number): Partial<Data> {
  const task = data.tasks.find((item) => item.id === id);
  if (data.clock) {
    if (data.clock.phase === "break" || readClock(data.clock, now).reached) {
      const completed = finishFocus(data, now);
      return { ...completed, ...startFocus({ ...data, ...completed, clock: null }, id, now) };
    }
    if (data.clock.taskId === id && data.clock.categoryId === task?.categoryId) return { selected: id };
    return { selected: id, clock: switchTask(data.clock, id, now, task?.category, task?.categoryId) };
  }
  const settings = data.oneOff ?? data.profile;
  const { mode, duration, activity } = settings;
  const clock = createClock(mode, "focus", mode === "pomodoro" ? duration : null, id, now);
  return {
    clock: { ...clock, alertDevice: data.alertDevice, settings, category: task?.category, categoryId: task?.categoryId, activity },
    selected: id,
    suggestion: 0,
    breakProfile: undefined,
    oneOff: undefined,
  };
}

export function finishFocus(data: Data, now: number, takeBreak = false): Partial<Data> {
  const { clock } = data;
  const profile = clock?.settings ?? data.profile;
  if (!clock || clock.phase === "break") return { clock: null, suggestion: 0, breakProfile: undefined };
  const item = entryFrom(clock, data.tasks, now, data.habits);
  const reading = readClock(clock, now);
  const complete = clock.mode === "pomodoro" && (reading.reached || clock.overtime);
  const rounds = data.rounds + (complete ? 1 : 0);
  const rest = breakMinutes(
    clock.mode,
    reading.elapsed,
    rounds,
    profile.short,
    profile.long,
    profile.rounds,
  );
  const history =
    item && !data.history.some((e) => e.id === item.id) ? [item, ...data.history] : data.history;
  const suggestion = !takeBreak && item && (clock.mode === "flowtime" || complete) ? rest : 0;
  return {
    history,
    rounds,
    selected: data.tasks.some((task) => task.id === data.selected && (task.done || task.archived))
      ? null
      : data.selected,
    clock:
      takeBreak && rest
        ? {
            ...createClock(clock.mode, "break", rest, null, now),
            alertDevice: data.alertDevice,
            breakKind: breakKind(clock.mode, rounds, profile.rounds),
            settings: profile,
          }
        : null,
    suggestion,
    breakProfile: suggestion ? profile : undefined,
  };
}

export function takeSuggestion(data: Data, now: number): Partial<Data> {
  if (data.clock || !data.suggestion) return {};
  const settings = data.breakProfile ?? data.profile;
  return {
    clock: {
      ...createClock(settings.mode, "break", data.suggestion, null, now),
      alertDevice: data.alertDevice,
      breakKind: breakKind(settings.mode, data.rounds, settings.rounds),
      settings,
    },
    suggestion: 0,
    breakProfile: undefined,
  };
}

export function extend(data: Data, extra: number, now: number) {
  if (!data.clock?.target) return {};
  const changed = changeTarget(
    data.clock,
    Math.max(data.clock.target, readClock(data.clock, now).elapsed) / 60_000 + extra,
    now,
  );
  return { clock: readClock(data.clock, now).reached ? resumeClock(changed, now) : changed };
}

export function overtime(data: Data, now: number) {
  if (!data.clock || !readClock(data.clock, now).reached) return {};
  const stopped = pauseClock(data.clock, now);
  return { clock: resumeClock({ ...stopped, target: null, overtime: true }, now) };
}

export function autoAdvance(data: Data, now: number) {
  const clock = data.clock;
  if (!clock || clock.since === null || clock.target === null || !readClock(clock, now).reached)
    return null;
  const due = clock.since + clock.target - totalTime(clock.intervals);
  if (now - due > 2000) return null;
  const settings = clock.settings ?? data.profile;
  const rest = clock.phase === "break";
  if (rest ? !settings.autoFocus : !settings.autoBreak) return null;
  const change = rest
    ? startFocus({ ...data, clock: null }, data.selected, now)
    : finishFocus(data, now, true);
  if (!change.clock) return null;
  return { ...change, clock: { ...change.clock, previousId: clock.id } };
}
