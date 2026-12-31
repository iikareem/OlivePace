import { expect, it } from "vitest";
import { sampleData } from "../workspace/sample";
import { rewardsFor } from "../garden/rewards";
import { timerCommand, timerView, type Appearance } from "./companion-window";
import { finishFocus } from "./actions";
import { minute, readClock, totalTime } from "./clock";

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

const apply = (data: ReturnType<typeof sampleData>, patch: Partial<typeof data> | undefined) => {
  if (!patch) throw new Error("command returned nothing");
  return { ...data, ...patch };
};

function started(now: number, mode: "pomodoro" | "stopwatch" = "pomodoro") {
  const data = sampleData(now);
  data.profile.mode = mode;
  const idle = timerView(data, now, arabic);
  return apply(data, timerCommand(data, idle.revision, "start", now));
}

it("adds five minutes to a running countdown and does nothing without a target", () => {
  const now = Date.now();
  const running = started(now);
  const view = timerView(running, now + 6000, arabic);
  const extended = apply(running, timerCommand(running, view.revision, "extend", now + 6000));
  expect(extended.clock!.target).toBe(running.clock!.target! + 5 * minute);
  expect(readClock(extended.clock!, now + 6000).remaining).toBe(
    (readClock(running.clock!, now + 6000).remaining ?? 0) + 5 * minute,
  );

  const stopwatch = started(now, "stopwatch");
  const open = timerView(stopwatch, now + 6000, arabic);
  expect(timerCommand(stopwatch, open.revision, "extend", now + 6000)).toBeUndefined();
});

it("starts a break only when the countdown has been reached", () => {
  const now = Date.now();
  const running = started(now);
  const early = timerView(running, now + 6000, arabic);
  expect(timerCommand(running, early.revision, "break", now + 6000)).toBeUndefined();

  const due = now + 25 * minute;
  const reached = timerView(running, due, arabic);
  expect(reached.status).toBe("reached");
  const rest = apply(running, timerCommand(running, reached.revision, "break", due));
  expect(rest.clock?.phase).toBe("break");
  expect(rest.history.length).toBe(running.history.length + 1);
});

it("starts overtime only when the countdown has been reached", () => {
  const now = Date.now();
  const running = started(now);
  const early = timerView(running, now + 6000, arabic);
  expect(timerCommand(running, early.revision, "overtime", now + 6000)).toBeUndefined();

  const due = now + 25 * minute;
  const reached = timerView(running, due, arabic);
  const later = apply(running, timerCommand(running, reached.revision, "overtime", due));
  expect(later.clock?.overtime).toBe(true);
  expect(later.clock?.target).toBeNull();
});

it("clears a break with endBreak", () => {
  const now = Date.now();
  const running = started(now);
  const due = now + 25 * minute;
  const reached = timerView(running, due, arabic);
  const rest = apply(running, timerCommand(running, reached.revision, "break", due));
  const during = timerView(rest, due + 1000, arabic);
  const done = apply(rest, timerCommand(rest, during.revision, "endBreak", due + 1000));
  expect(done.clock).toBeNull();
});

it("selects a task when idle, switches while running, and refuses unknown or archived ids", () => {
  const now = Date.now();
  const idle = sampleData(now);
  const other = idle.tasks[1]!.id;
  const view = timerView(idle, now, arabic);
  const picked = apply(idle, timerCommand(idle, view.revision, { type: "select", taskId: other }, now));
  expect(picked.selected).toBe(other);
  expect(picked.clock).toBeNull();

  const running = started(now);
  const next = running.tasks[1]!.id;
  const live = timerView(running, now + 6000, arabic);
  const switched = apply(
    running,
    timerCommand(running, live.revision, { type: "select", taskId: next }, now + 6000),
  );
  expect(switched.selected).toBe(next);
  expect(switched.clock?.taskId).toBe(next);

  const none = apply(idle, timerCommand(idle, view.revision, { type: "select", taskId: null }, now));
  expect(none.selected).toBeNull();

  expect(timerCommand(idle, view.revision, { type: "select", taskId: "missing" }, now)).toBeUndefined();
  const archived = {
    ...idle,
    tasks: idle.tasks.map((task, i) => (i === 1 ? { ...task, archived: true } : task)),
  };
  expect(timerCommand(archived, timerView(archived, now, arabic).revision, { type: "select", taskId: other }, now)).toBeUndefined();
});

it("rejects every new command when the revision is stale", () => {
  const now = Date.now();
  const idle = sampleData(now);
  const idleView = timerView(idle, now, arabic);
  const running = started(now);
  const live = timerView(running, now + 1000, arabic);
  const due = now + 25 * minute;
  const reached = timerView(running, due, arabic);
  const rest = apply(running, timerCommand(running, reached.revision, "break", due));
  const during = timerView(rest, due + 1000, arabic);

  expect(timerCommand(running, idleView.revision, "extend", now + 1000)).toBeUndefined();
  expect(timerCommand(running, idleView.revision, "break", due)).toBeUndefined();
  expect(timerCommand(running, idleView.revision, "overtime", due)).toBeUndefined();
  expect(timerCommand(rest, live.revision, "endBreak", due + 1000)).toBeUndefined();
  expect(timerCommand(idle, live.revision, { type: "select", taskId: idle.tasks[1]!.id }, now)).toBeUndefined();
  expect(timerCommand(running, idleView.revision, { type: "select", taskId: idle.tasks[1]!.id }, now + 1000)).toBeUndefined();
  void during;
});

it("starts the next focus from a finished break, and only then", () => {
  const now = Date.now();
  const running = started(now);
  const over = now + running.clock!.target! + 1;
  const resting = apply(running, timerCommand(running, timerView(running, over, arabic).revision, "break", over));
  const { revision } = timerView(resting, over, arabic);
  expect(timerCommand(resting, revision, "start", over + 1000)).toBeUndefined();
  const rested = over + resting.clock!.target! + 1;
  const next = timerCommand(resting, revision, "start", rested)!;
  expect(next.clock).toMatchObject({ phase: "focus", taskId: resting.selected });
  expect(timerCommand(running, timerView(running, now, arabic).revision, "start", now)).toBeUndefined();
});

it("tells the panel what was done, what follows and when it ends", () => {
  const now = Date.now();
  const running = { ...started(now), rounds: 3 };
  running.clock = { ...running.clock!, settings: { ...running.profile, rounds: 4, long: 15 } };
  const { target } = running.clock;
  expect(timerView(running, now + minute, arabic)).toMatchObject({ round: 3, rounds: 4, rest: 15, worked: 1, ms: target! - minute, at: now + minute, ends: now + target! });
  expect(timerView(running, now + target! + 1, arabic)).toMatchObject({ status: "reached", worked: target! / minute, ends: null, ms: 0 });
  const idle = { ...running, clock: null };
  expect(timerView(idle, now, arabic)).toMatchObject({ status: "idle", ends: now + idle.profile.duration * minute });
});
