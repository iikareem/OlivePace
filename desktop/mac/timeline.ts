import { blocksOn } from "@/features/planning/planning";
import { dayStart, shiftDay, type Block } from "@/features/workspace/model";

const minute = 60_000;
const least = 15;

// 1380 or 1500 on the days the clocks change.
export function dayMinutes(day: string) {
  return (dayStart(shiftDay(day, 1)) - dayStart(day)) / minute;
}

type Placed = { block: Block; top: number; height: number; column: number; columns: number };

// In minutes from local midnight. Blocks that would cover each other share the width.
export function layoutDay(blocks: Block[], day: string): Placed[] {
  const start = dayStart(day);
  const total = dayMinutes(day);
  const placed: Placed[] = blocksOn(blocks, day).map((block) => {
    const from = Math.max(0, (block.from - start) / minute);
    const height = Math.max(least, Math.min(total, (block.to - start) / minute) - from);
    return { block, top: Math.min(from, total - height), height, column: 0, columns: 1 };
  }).sort((a, b) => a.top - b.top || b.height - a.height);
  let group: Placed[] = [];
  let ends: number[] = [];
  for (const item of placed) {
    if (ends.every((end) => end <= item.top)) {
      group = [];
      ends = [];
    }
    const free = ends.findIndex((end) => end <= item.top);
    item.column = free < 0 ? ends.length : free;
    ends[item.column] = item.top + item.height;
    group.push(item);
    for (const other of group) other.columns = ends.length;
  }
  return placed;
}
