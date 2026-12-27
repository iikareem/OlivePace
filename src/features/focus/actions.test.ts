import { expect, it } from "vitest";
import { dataSchema } from "../data/schema";
import { emptyData, localDay, minutesOn, newTask, type Data } from "../workspace/model";
import { autoAdvance, extend, finishFocus, overtime, startFocus, takeSuggestion } from "./actions";
import { changeTarget, minute, pauseClock, readClock, resumeClock, totalTime } from "./clock";

const t = +new Date("2026-06-09T09:00:00");
const at = (n: number) => t + n * minute;
const apply = (d: Data, change: Partial<Data> | null) =>
  dataSchema.parse(JSON.parse(JSON.stringify({ ...d, ...change })));

it("keeps local estimates and daily progress accurate around pause, edits, reload and overtime", () => {
  let d = emptyData();
  d = apply(d, startFocus(d, null, t));
  expect(readClock(d.clock!, at(3)).finishAt).toBe(at(25));
  d = apply(d, { clock: pauseClock(d.clock!, at(10)) });
  expect(readClock(d.clock!, at(15)).finishAt).toBeNull();
  d = apply(d, { clock: resumeClock(d.clock!, at(15)) });
  expect(readClock(d.clock!, at(17)).finishAt).toBe(at(30));
  d = apply(d, { clock: changeTarget(d.clock!, 30, at(20)) });
  expect(readClock(d.clock!, at(20)).finishAt).toBe(at(35));
  expect(readClock(d.clock!, at(200))).toMatchObject({
    reached: true,
    finishAt: null,
    elapsed: 30 * minute,
  });
  d = apply(d, overtime(d, at(40)));
  expect(readClock(d.clock!, at(45)).finishAt).toBeNull();
  d = apply(d, finishFocus(d, at(45), true));
  expect(minutesOn(d, localDay(t), at(50))).toBe(35);
  expect(d.rounds).toBe(1);
  expect(d.clock!.phase).toBe("break");
  d = apply(d, finishFocus(d, at(47)));
  expect(d.history).toHaveLength(1);
  expect(d.clock).toBeNull();
});

it("counts completed rounds only, offers long breaks and never catches up missed rounds", () => {
  let d = emptyData();
  d = apply(d, startFocus(d, null, t));
  d = apply(d, finishFocus(d, at(2)));
  expect(d.rounds).toBe(0);
  d.profile = { ...d.profile, autoBreak: true, autoFocus: true };
  for (let i = 0; i < 4; i++) {
    const offset = 5 + i * 30;
    if (!d.clock) d = apply(d, startFocus(d, null, at(offset)));
    expect(autoAdvance(d, at(offset + 90))).toBeNull();
    d = apply(d, autoAdvance(d, at(offset + 25)));
    expect(d.clock!.target).toBe((i === 3 ? 15 : 5) * minute);
    d = apply(d, autoAdvance(d, at(offset + 25 + (i === 3 ? 15 : 5))));
    expect(d.clock!.phase).toBe("focus");
  }
  expect(d.rounds).toBe(4);
  expect(minutesOn(d, localDay(t), at(135))).toBe(102);
});

it("applies a single Flowtime override, suggesting a matching break without changing defaults", () => {
  let d = emptyData();
  d.oneOff = { ...d.profile, mode: "flowtime", activity: "Design" };
  d = apply(d, startFocus(d, null, t));
  expect(d.oneOff).toBeUndefined();
  d = apply(d, finishFocus(d, at(11)));
  expect(d.suggestion).toBe(3);
  d = apply(d, takeSuggestion(d, at(20)));
  expect(d.clock).toMatchObject({ mode: "flowtime", phase: "break", target: 3 * minute });
  d = apply(d, startFocus(d, null, at(21)));
  expect(d.clock!.mode).toBe("pomodoro");
  expect(d.history[0]!.activity).toBe("Design");
  expect(minutesOn(d, localDay(t), at(21))).toBe(11);
});

it("splits tasks, extends a reached countdown and starts another task at zero", () => {
  let d = emptyData();
  const a = { ...newTask("A", localDay(t)), category: "Writing" },
    b = newTask("B", localDay(t));
  d.tasks = [a, b];
  d = apply(d, startFocus(d, a.id, t));
  d = apply(d, startFocus(d, b.id, at(8)));
  d = apply(d, extend(d, 5, at(28)));
  expect(readClock(d.clock!, at(29)).remaining).toBe(4 * minute);
  d = apply(d, startFocus(d, a.id, at(35)));
  expect(d.history).toHaveLength(1);
  expect(d.history[0]!.intervals.map((i) => [i.taskId, (i.to - i.from) / minute])).toEqual([
    [a.id, 8],
    [b.id, 17],
    [b.id, 5],
  ]);
  expect(d.history[0]!.intervals[0]!.category).toBe("Writing");
  expect(totalTime(d.history[0]!.intervals)).toBe(30 * minute);
  expect(d.tasks.every((task) => !task.done)).toBe(true);
  expect(d.clock).toMatchObject({ taskId: a.id, since: at(35) });
});
