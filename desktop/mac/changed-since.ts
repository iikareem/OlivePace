import { categoryName } from "@/features/planning/categories";
import { equivalent } from "@/features/workspace/changes";
import { nameOf, type Data, type Named, type Translate } from "@/features/workspace/model";
import type { Locale } from "@/lib/preferences";
import { countText, words } from "./text";

export type Change = { name?: string; note: string };
type Row = Named & { done?: boolean; archived?: boolean; removed?: boolean };

const settings = ["language", "theme", "palette", "layouts", "daily", "home", "rewards", "defaults", "profile", "profiles", "oneOff", "companion", "pot", "inventory", "audio", "notifications", "shortcuts"] as const;

// What one version did to the last one both sides had. Without that one the two versions
// are compared with each other, and then only what this side has or did is certain.
export function changedSince(data: Data, before: Data, known: boolean, locale: Locale): Change[] {
  const t = words(locale);
  const found: Change[] = [];
  const rows = (now: Row[] = [], then: Row[] = [], more?: (row: Row, old: Row) => string | undefined) => {
    const old = new Map(then.map((row) => [row.id, row]));
    const here = new Set(now.map((row) => row.id));
    for (const row of now) {
      const past = old.get(row.id);
      if (past && equivalent(row, past)) continue;
      const name = nameOf(row, locale);
      if (!past) {
        if (!row.removed) found.push({ name, note: t("added", "اتضافت") });
        continue;
      }
      // Undone here can also mean done there, so only a known past tells it apart.
      const back = !known && (past.removed && !row.removed || past.archived && !row.archived || past.done && !row.done);
      const note = row.removed && !past.removed ? t("removed", "اتمسحت")
        : row.archived && !past.archived ? t("archived", "في الأرشيف")
        : row.done && !past.done ? t("done", "خلصت")
        : name !== nameOf(past, locale) ? t("renamed", "اسمها اتغيّر")
        : back ? undefined
        : past.removed && !row.removed || past.archived && !row.archived ? t("restored", "رجعت")
        : past.done && !row.done ? t("reopened", "اتفتحت تاني")
        : more?.(row, past) ?? t("changed", "اتعدّلت");
      if (note) found.push({ name, note });
    }
    if (known) for (const row of then) if (!here.has(row.id) && !row.removed) found.push({ name: nameOf(row, locale), note: t("removed", "اتمسحت") });
  };
  const sameClock = equivalent(data.clock, before.clock);
  if (data.clock && !sameClock) {
    const task = data.tasks.find((item) => item.id === data.clock!.taskId);
    found.push({ name: task ? nameOf(task, locale) : t("Unassigned", "بدون مهمة"), note: t("timer", "المؤقت") });
  } else if (!sameClock && known) found.push({ note: t("Timer finished", "المؤقت خلص") });
  rows(data.tasks, before.tasks, (row) => {
    const [now, then] = [data, before].map((side) => categoryName(side, side.tasks.find((task) => task.id === row.id)!));
    return now !== then ? t(`moved to ${now || "Uncategorized"}`, `اتنقلت لـ${now || "من غير تصنيف"}`) : undefined;
  });
  const categories = (list: Data["categories"]) => list?.map((item) => ({ ...item, title: item.name, archived: item.status === "archived", removed: item.status === "removed" }));
  rows(categories(data.categories), categories(before.categories));
  rows(data.habits, before.habits);
  rows(data.goals, before.goals);
  rows(data.blocks, before.blocks);
  rows(data.inbox, before.inbox);
  const sessions = (list: typeof data.history, other: typeof data.history) => {
    const ids = new Set(other.map((entry) => entry.id));
    return list.filter((entry) => !ids.has(entry.id)).length;
  };
  const count = (many: number) => countText(many, locale, ["session", "sessions"], ["جلسة", "جلستين", "جلسات", "جلسة"]);
  const more = sessions(data.history, before.history);
  if (more) found.push({ note: t(`${more} more ${more === 1 ? "session" : "sessions"}`, `${count(more)} زيادة`) });
  const gone = known ? sessions(before.history, data.history) : 0;
  if (gone) found.push({ note: t(`${count(gone)} removed`, `${count(gone)} اتمسحت`) });
  const old = new Map(before.history.map((entry) => [entry.id, entry]));
  const edited = data.history.filter((entry) => old.has(entry.id) && !equivalent(entry, old.get(entry.id))).length;
  if (edited) found.push({ note: t(`${count(edited)} edited`, `${count(edited)} اتعدّلت`) });
  if (!equivalent(data.reviews, before.reviews)) found.push({ note: t("Reviews changed", "المراجعات اتغيّرت") });
  if (settings.some((key) => !equivalent(data[key], before[key]))) found.push({ note: t("Settings changed", "الإعدادات اتغيّرت") });
  const ids = (side: Data) => [...side.tasks, ...side.categories ?? []].map((item) => item.id);
  const shared = (side: Data, other: Data) => { const both = new Set(ids(other)); return ids(side).filter((id) => both.has(id)); };
  if (!found.length && !equivalent(shared(data, before), shared(before, data))) found.push({ note: t("Another order in Plan", "ترتيب مختلف في الخطة") });
  const added = t("added", "اتضافت");
  return [...found.filter(({ note }) => note === added), ...found.filter(({ note }) => note !== added)];
}

export function counts(data: Data, t: Translate) {
  return `${data.history.length} ${t("sessions", "جلسات")} · ${data.tasks.length} ${t("tasks", "مهام")} · ${data.habits.length} ${t("habits", "عادات")}`;
}
