import type { Locale, Palette, Theme } from "@/lib/preferences";
import { nameOf, type Data } from "../workspace/model";
import { finishFocus, startFocus } from "./actions";
import { digits, minute, pauseClock, readClock, resumeClock } from "./clock";

export const windowSizes = {
  minimal: { width: 220, height: 108 },
  compact: { width: 284, height: 174 },
  expanded: { width: 330, height: 242 },
};
export type Display = keyof typeof windowSizes;
export type TimerCommand = "start" | "pause" | "resume" | "finish";
export type Appearance = { locale: Locale; theme: Theme; palette: Palette };

function revision(data: Data) {
  const clock = data.clock;
  return clock
    ? [clock.id, clock.since, clock.target, clock.taskId].join(":")
    : "idle:" + (data.selected ?? "");
}

export function timerView(data: Data, now: number, appearance: Appearance) {
  const { clock } = data;
  const profile = clock?.settings ?? data.oneOff ?? data.profile;
  const reading = clock && readClock(clock, now);
  const target = clock ? clock.target : profile.mode === "pomodoro" ? profile.duration * minute : null;
  const ms = reading ? reading.remaining ?? reading.elapsed : target ?? 0;
  const task = data.tasks.find((entry) => entry.id === (clock?.taskId ?? data.selected));
  return {
    ...appearance,
    revision: revision(data),
    mode: clock?.mode ?? profile.mode,
    phase: clock?.phase ?? "focus",
    status: !reading ? "idle" : reading.reached ? "reached" : reading.running ? "running" : "paused",
    time: digits(ms, target !== null),
    progress: target ? 1 - ms / target : (ms % minute) / minute,
    timed: target !== null,
    task: task && clock?.phase !== "break" ? nameOf(task, appearance.locale) : "",
    accent: profile.accent,
  } as const;
}
export type TimerView = ReturnType<typeof timerView>;

// Receivers only submit intentions. Check the owner’s live state, including
// the pause point, before sending a single patch through the normal sync path.
export function timerCommand(data: Data, expected: string, action: TimerCommand, now: number) {
  if (revision(data) !== expected) return;
  const { clock } = data;
  if (!clock) return action === "start" ? startFocus(data, data.selected, now) : undefined;
  if (action === "finish") return finishFocus(data, now);
  const state = readClock(clock, now);
  if (state.reached) return;
  if (action === "pause" && state.running) return { clock: pauseClock(clock, now) };
  if (action === "resume" && !state.running) return { clock: resumeClock(clock, now) };
}
