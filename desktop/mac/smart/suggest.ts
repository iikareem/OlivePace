import type { Category, Data, Task } from "@/features/workspace/model";

const STOP = new Set(["the", "and", "for", "with", "this", "that", "from", "into", "على", "إلى", "مع"].map(fold));
const minute = 60_000;

function letters(text: string) {
  const plain: { char: string; at: number }[] = [];
  let at = 0;
  for (const letter of text) {
    for (const char of letter.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()) {
      plain.push({ char: ({ ة: "ه", ى: "ي", "’": "'" } as Record<string, string>)[char] ?? char, at });
    }
    at += letter.length;
  }
  return plain;
}

export function fold(text: string) {
  return letters(text).map((letter) => letter.char).join("");
}

function words(text: string) {
  return fold(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3 && !STOP.has(word));
}

function leader(counts: Map<string, number>, least: number, lead: number) {
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= least && first[1] >= (second?.[1] ?? 0) * lead ? first[0] : null;
}

function active(data: Data, id: string | null) {
  return data.categories?.find((category) => category.id === id && category.status === "active") ?? null;
}

export function suggestCategory(title: string, data: Data, now: number): Category | null {
  void now;
  const wanted = new Set(words(title));
  const counts = new Map<string, number>();
  for (const task of data.tasks) {
    if (task.archived || !task.categoryId || !words(task.title).some((word) => wanted.has(word))) continue;
    counts.set(task.categoryId, (counts.get(task.categoryId) ?? 0) + 1);
  }
  return active(data, leader(counts, 2, 2));
}

export function usedMost(data: Data, now: number): Category | null {
  const spent = new Map<string, number>();
  for (const { from, to, categoryId } of data.history.flatMap((entry) => entry.intervals)) {
    if (!active(data, categoryId ?? null) || to < now - 14 * 24 * 60 * minute || to > now) continue;
    spent.set(categoryId!, (spent.get(categoryId!) ?? 0) + to - from);
  }
  return active(data, leader(spent, 1, 1));
}

export function nextTasks(data: Data, now: number): { next: Task | null; block: Task | null } {
  const open = data.tasks.filter((task) => !task.done && !task.archived);
  const current = data.blocks.find((block) => block.from <= now && block.to > now && open.some((task) => task.id === block.taskId));
  const next = open.find((task) => task.queued) ?? null;
  const block = open.find((task) => task.id === current?.taskId) ?? null;
  return { next, block: block === next ? null : block };
}

export function suggestMinutes(title: string, data: Data): number | null {
  const name = fold(title.trim());
  const worked = (task: Task) => data.history.flatMap((entry) => entry.intervals).filter((interval) => interval.taskId === task.id);
  const ended = (task: Task) => Math.max(0, ...worked(task).map((interval) => interval.to));
  const [latest] = data.tasks
    .filter((task) => task.done && !task.removed && fold(task.title.trim()) === name)
    .sort((a, b) => (b.completed ?? "").localeCompare(a.completed ?? "") || ended(b) - ended(a));
  const spent = latest ? worked(latest).reduce((sum, interval) => sum + interval.to - interval.from, 0) / minute : 0;
  return spent ? Math.max(5, Math.round(spent / 5) * 5) : null;
}

export function duplicate(title: string, data: Data): Task | null {
  const needle = fold(title.trim());
  if (!needle) return null;
  return data.tasks.find((task) => {
    if (task.done || task.archived) return false;
    const name = fold(task.title.trim());
    return name === needle || (needle.length >= 8 && name.startsWith(needle));
  }) ?? null;
}

export function match(query: string, label: string): { rank: 0 | 1; from: number; to: number } | null {
  const needle = fold(query.trim());
  if (!needle) return null;
  const plain = letters(label);
  const text = plain.map((letter) => letter.char).join("");
  let found = -1;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    const start = !at || !/[\p{L}\p{N}]/u.test(text[at - 1]!);
    if (found < 0 || start) found = at;
    if (start) break;
  }
  if (found < 0) return null;
  const end = found + needle.length;
  return {
    rank: !found || !/[\p{L}\p{N}]/u.test(text[found - 1]!) ? 0 : 1,
    from: plain[found]!.at,
    to: plain[end]?.at ?? label.length,
  };
}
