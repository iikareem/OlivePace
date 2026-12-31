import { CircleDashed, ListChecks } from "lucide-react";
import type { Choice } from "@/components/ui/picker";
import { nameOf, type Screen, type Task } from "../workspace/model";
import { tasksByCategory } from "./categories";
import { CategoryMark, categoryLabel } from "./category-controls";

export function taskChoices(screen: Screen, tasks: Task[], none?: string): Choice[] {
  const { data, t, locale } = screen;
  const grouped = tasksByCategory(tasks);
  const result: Choice[] = none ? [{ id: "", label: none, icon: <CircleDashed size={18} /> }] : [];
  for (const category of [...(data.categories ?? []), undefined]) {
    const rows = grouped.get(category?.id ?? "");
    if (!rows) continue;
    for (const task of rows) {
      const due = task.date && new Date(task.date + "T12:00").toLocaleDateString(locale, {
        day: "numeric", month: "short", year: "numeric",
      });
      result.push({
        id: task.id,
        group: categoryLabel(t, category),
        label: nameOf(task, locale),
        icon: category ? <CategoryMark category={category} /> : <ListChecks size={18} />,
        detail: [task.done && t("Done", "خلصت"), due, task.dueTime].filter(Boolean).join(" · "),
      });
    }
  }
  return result;
}
