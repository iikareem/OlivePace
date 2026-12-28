export function equivalent(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    equivalent((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

// Reapply only the fields actually edited in an open form. Never resurrect
// a row removed or archived on another device.
export function mergeDraft<T extends { id: string }>(before: T, draft: T, latest: T | undefined): T | null {
  if (!latest || before.id !== latest.id || draft.id !== before.id) return null;
  if ("archived" in latest && latest.archived) return null;
  const merged = { ...latest };
  for (const key of Object.keys(draft) as (keyof T)[]) {
    if (equivalent(before[key], draft[key])) continue;
    if (!equivalent(before[key], latest[key]) && !equivalent(draft[key], latest[key])) return null;
    merged[key] = draft[key];
  }
  return merged;
}
