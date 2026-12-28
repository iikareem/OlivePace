import { expect, it } from "vitest";
import { sampleData } from "../workspace/sample";
import { rewardsFor } from "../garden/rewards";
import { timerCommand, timerView, type Appearance } from "./companion-window";
import { finishFocus } from "./actions";
import { minute, totalTime } from "./clock";

const arabic: Appearance = { locale: "ar-EG", palette: "autumn", theme: "system" };

it.each(["pomodoro", "stopwatch", "flowtime"] as const)("controls the existing %s and rejects outdated commands", (mode) => {
  const now = Date.now();
  const data = sampleData(now);
  data.profile.mode = mode;
  const initial = timerView(data, now, arabic);
  const current = { ...data, ...timerCommand(data, initial.revision, "start", now) };
  expect(timerCommand(current, initial.revision, "start", now)).toBeUndefined();
  const view = timerView(current, now + 6000, arabic);
  expect(view.task).toBe(data.tasks[0]!.ar);
  expect(view.time).toBe(mode === "pomodoro" ? "24:54" : "00:06");
  const paused = { ...current, ...timerCommand(current, view.revision, "pause", now + 6000) };
  const later = timerView(paused, now + 3600000, arabic);
  expect(later.time).toBe(view.time);
  expect(timerCommand(paused, view.revision, "finish", now + 7000)).toBeUndefined();
  const resumed = { ...paused, ...timerCommand(paused, later.revision, "resume", now + 3600000) };
  const end = now + 3600000 + minute;
  const last = timerView(resumed, end, arabic);
  const finished = { ...resumed, ...timerCommand(resumed, last.revision, "finish", end) };
  expect(finished.history.length).toBe(data.history.length + 1);
  expect(totalTime(finished.history[0]!.intervals)).toBe(minute + 6000);
  expect(timerCommand(finished, last.revision, "finish", end + 50)).toBeUndefined();
  expect(rewardsFor(finished)).toEqual(rewardsFor({ ...resumed, ...finishFocus(resumed, end) }));
});
