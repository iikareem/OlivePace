import { describe, expect, it } from "vitest";
import {
  breakMinutes,
  changeTarget,
  createClock,
  elapsed,
  pauseClock,
  readClock,
  resumeClock,
  switchTask,
  type Mode,
} from "./clock";

const start = (mode: Mode = "pomodoro") =>
  createClock(mode, "focus", mode === "pomodoro" ? 25 : null, "a", 0);

describe("focus clock", () => {
  it("keeps active intervals separate across pause, switch and reload", () => {
    const paused = pauseClock(start(), 600_000);
    expect(readClock(paused, 900_000).remaining).toBe(900_000);
    const switched = switchTask(resumeClock(paused, 900_000), "b", 1_200_000);
    const restored = JSON.parse(JSON.stringify(switched));
    expect(readClock(restored, 1_800_000)).toMatchObject({ reached: true, elapsed: 1_500_000 });
    expect(pauseClock(restored, 1_900_000).intervals.map((i) => i.to - i.from)).toEqual([
      600_000, 300_000, 600_000,
    ]);
  });

  it("does not discard focus when a target shrinks or count time spent deciding", () => {
    const zero = changeTarget(start(), 5, 600_000);
    expect(elapsed(zero, 1_000_000)).toBe(600_000);
    expect(readClock(zero, 1_000_000).reached).toBe(true);
    const extended = resumeClock(changeTarget(zero, 15, 1_000_000), 1_000_000);
    expect(readClock(extended, 1_060_000).remaining).toBe(240_000);
  });

  it("counts up without limits and suggests a capped Flowtime break", () => {
    for (const mode of ["stopwatch", "flowtime"] as const) {
      expect(readClock(start(mode), 10_800_000)).toMatchObject({
        elapsed: 10_800_000,
        remaining: null,
        reached: false,
      });
    }
    expect(breakMinutes("flowtime", 301_000, 0)).toBe(2);
    expect(breakMinutes("flowtime", 10_800_000, 0)).toBe(20);
    expect(breakMinutes("stopwatch", 10_800_000, 0)).toBe(0);
    expect(breakMinutes("pomodoro", 1_500_000, 4)).toBe(15);
    expect(breakMinutes("pomodoro", 1_500_000, 3)).toBe(5);
  });
});
