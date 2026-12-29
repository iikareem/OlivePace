import type { Profile } from "../workspace/model";
export type Mode = "pomodoro" | "stopwatch" | "flowtime";
export type Allocation = { category?: string; categoryId?: string };
export type Interval = Allocation & { from: number; to: number; taskId: string | null };
export type Clock = {
  id: string;
  mode: Mode;
  phase: "focus" | "break";
  started: number;
  since: number | null;
  target: number | null;
  taskId: string | null;
  intervals: Interval[];
  overtime?: boolean;
  previousId?: string;
  alertDevice?: string;
  breakKind?: "short" | "long";
  settings?: Profile;
  activity?: string;
  category?: string;
  categoryId?: string;
};

export const minute = 60_000;

export function createClock(
  mode: Mode,
  phase: Clock["phase"],
  minutes: number | null,
  taskId: string | null,
  now: number,
): Clock {
  return {
    id: crypto.randomUUID(),
    mode,
    phase,
    taskId,
    started: now,
    since: now,
    target: minutes === null ? null : minutes * minute,
    intervals: [],
  };
}

export function totalTime(intervals: Interval[]) {
  return intervals.reduce((sum, i) => sum + i.to - i.from, 0);
}

export function elapsed(clock: Clock, now: number) {
  const saved = totalTime(clock.intervals);
  const active = clock.since === null ? 0 : Math.max(0, now - clock.since);
  return saved + Math.min(active, Math.max(0, (clock.target ?? Infinity) - saved));
}

export function readClock(clock: Clock, now: number) {
  const ms = elapsed(clock, now);
  const remaining = clock.target === null ? null : Math.max(0, clock.target - ms);
  const running = clock.since !== null && remaining !== 0;
  const finishAt = running && remaining !== null ? now + remaining : null;
  return { elapsed: ms, remaining, reached: remaining === 0, running, finishAt };
}

export function pauseClock(clock: Clock, now: number): Clock {
  if (clock.since === null) return clock;
  const duration = elapsed(clock, now) - totalTime(clock.intervals);
  const interval = {
    from: clock.since,
    to: clock.since + duration,
    taskId: clock.taskId,
    category: clock.category,
    categoryId: clock.categoryId,
  };
  return {
    ...clock,
    since: null,
    intervals: duration > 0 ? [...clock.intervals, interval] : clock.intervals,
  };
}

export function resumeClock(clock: Clock, now: number): Clock {
  if (clock.since !== null || readClock(clock, now).reached) return clock;
  return { ...clock, since: Math.max(now, clock.intervals.at(-1)?.to ?? clock.started) };
}

export function switchTask(clock: Clock, taskId: string | null, now: number, category?: string, categoryId?: string) {
  const changed = { ...pauseClock(clock, now), taskId, category, categoryId };
  return clock.since === null ? changed : resumeClock(changed, now);
}

export function changeTarget(clock: Clock, minutes: number, now: number): Clock {
  const changed = { ...pauseClock(clock, now), target: Math.round(minutes * minute) };
  return readClock(clock, now).running ? resumeClock(changed, now) : changed;
}

export function breakKind(mode: Mode, completed: number, rounds: number) {
  return mode === "pomodoro" && completed > 0 && completed % rounds === 0 ? "long" : "short";
}

export function breakMinutes(mode: Mode, ms: number, completed: number, short = 5, long = 15, rounds = 4) {
  if (mode === "stopwatch") return 0;
  if (mode === "flowtime") return Math.min(20, Math.ceil(ms / (5 * minute)));
  return breakKind(mode, completed, rounds) === "long" ? long : short;
}

export function digits(milliseconds: number, countdown = false) {
  const seconds = Math.max(0, (countdown ? Math.ceil : Math.floor)(milliseconds / 1000));
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((value) => String(value).padStart(2, "0")).join(":");
}
