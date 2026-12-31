import { useEffect, useId, useSyncExternalStore } from "react";
import type { CategoryMode } from "@/features/planning/use-category-draft";
import type { Block, Category, Entry, Goal, Habit, Task } from "@/features/workspace/model";

// What a sheet shows. An item that is not saved yet is a new one.
export type Shown =
  | { kind: "task"; item: Task; idea?: string }
  | { kind: "habit"; item: Habit }
  | { kind: "goal"; item: Goal; links?: string[] }
  | { kind: "block"; item: Block }
  | { kind: "session"; item: Entry }
  | { kind: "category"; item?: Category; mode?: CategoryMode }
  | { kind: "categories" };

// The native menus and shortcuts stand back while any sheet or panel is open.
let open = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function change(by: number) {
  open += by;
  tell();
}

export function useOpenSheet() {
  useEffect(() => {
    change(1);
    return () => change(-1);
  }, []);
}

export function useSheetOpen() {
  return useSyncExternalStore(listen, () => open > 0);
}

// Text and choices that are not saved yet. The page stays loaded while there are any.
const drafts = new Set<unknown>();
export function markDraft(key: unknown, on: boolean) {
  if (on === drafts.has(key)) return;
  if (on) drafts.add(key);
  else drafts.delete(key);
  tell();
}

export function useDraft(on: boolean) {
  const key = useId();
  useEffect(() => {
    markDraft(key, on);
    return () => markDraft(key, false);
  }, [key, on]);
}

export function useDrafting() {
  return useSyncExternalStore(listen, () => drafts.size > 0);
}
