import { beforeEach, describe, expect, it } from "vitest";
import type { Block } from "@/features/workspace/model";
import { dayMinutes, layoutDay } from "./timeline";

beforeEach(() => { process.env.TZ = "Africa/Cairo"; });

const ms = (time: string) => +new Date(time);
const block = (id: string, from: string, to: string): Block => ({ id, title: id, from: ms(from), to: ms(to) });
const on = (day: string, id: string, from: string, to: string) => block(id, `${day}T${from}`, `${day}T${to}`);
const brief = (blocks: Block[], day: string) =>
  layoutDay(blocks, day).map(({ block: { id }, top, height, column, columns }) => [id, top, height, column, columns]);

describe("layoutDay", () => {
  const day = "2026-12-31";

  it("places a block in minutes from midnight and leaves other days out", () => {
    expect(brief([on(day, "a", "10:00", "10:55"), on("2026-12-30", "b", "10:00", "11:00")], day)).toEqual([["a", 600, 55, 0, 1]]);
  });

  it("shares the width between overlapping blocks only", () => {
    expect(brief([
      on(day, "late", "13:00", "14:00"), on(day, "b", "10:30", "11:30"), on(day, "a", "10:00", "11:00"), on(day, "c", "11:00", "12:00"),
    ], day)).toEqual([
      ["a", 600, 60, 0, 2], ["b", 630, 60, 1, 2], ["c", 660, 60, 0, 2], ["late", 780, 60, 0, 1],
    ]);
  });

  it("gives touching blocks the full width", () => {
    expect(brief([on(day, "a", "10:00", "11:00"), on(day, "b", "11:00", "12:00")], day)).toEqual([["a", 600, 60, 0, 1], ["b", 660, 60, 0, 1]]);
  });

  it("puts three at once next to each other", () => {
    expect(brief([on(day, "a", "09:00", "12:00"), on(day, "b", "09:00", "10:00"), on(day, "c", "09:30", "11:00")], day))
      .toEqual([["a", 540, 180, 0, 3], ["b", 540, 60, 1, 3], ["c", 570, 90, 2, 3]]);
  });

  it("cuts a block across midnight on both days", () => {
    const night = [block("night", "2026-12-31T23:00", "2027-01-01T01:30")];
    expect(brief(night, day)).toEqual([["night", 1380, 60, 0, 1]]);
    expect(brief(night, "2027-01-01")).toEqual([["night", 0, 90, 0, 1]]);
    expect(brief(night, "2027-01-02")).toEqual([]);
  });

  it("fills the whole of a day in the middle of a longer block", () => {
    expect(brief([block("trip", "2026-12-30T20:00", "2027-01-02T08:00")], day)).toEqual([["trip", 0, 1440, 0, 1]]);
  });

  it("draws at least 15 minutes, inside the day, and keeps short neighbours apart", () => {
    expect(brief([on(day, "a", "10:00", "10:05"), on(day, "b", "10:05", "10:35")], day)).toEqual([["a", 600, 15, 0, 2], ["b", 605, 30, 1, 2]]);
    expect(brief([block("end", "2026-12-31T23:55", "2027-01-01T00:00")], day)).toEqual([["end", 1425, 15, 0, 1]]);
  });

  it("follows the 23-hour and the 25-hour day", () => {
    // Cairo moves the clock forward at midnight on 24 April 2026 and back at the end of 29 October.
    expect(dayMinutes("2026-04-24")).toBe(23 * 60);
    expect(brief([on("2026-04-24", "a", "09:00", "10:00")], "2026-04-24")).toEqual([["a", 480, 60, 0, 1]]);
    expect(dayMinutes("2026-10-29")).toBe(25 * 60);
    process.env.TZ = "Europe/London";
    expect(dayMinutes("2026-03-29")).toBe(23 * 60);
    expect(brief([on("2026-03-29", "a", "09:00", "10:00")], "2026-03-29")).toEqual([["a", 480, 60, 0, 1]]);
    expect(dayMinutes("2026-10-25")).toBe(25 * 60);
    expect(brief([on("2026-10-25", "a", "09:00", "10:00")], "2026-10-25")).toEqual([["a", 600, 60, 0, 1]]);
    expect(brief([block("night", "2026-10-25T23:00", "2026-10-26T01:00")], "2026-10-25")).toEqual([["night", 1440, 60, 0, 1]]);
  });
});
