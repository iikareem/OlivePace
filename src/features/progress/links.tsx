import { useState } from "react";
import { ChevronDown, Folder, Link2, ListChecks, X } from "lucide-react";
import { ChoiceList } from "@/components/ui/picker";
import { activeCategories } from "../planning/categories";
import { categoryChoices, categoryLabel } from "../planning/category-controls";
import { taskChoices } from "../planning/choices";
import { Segments } from "../planning/editor";
import { nameOf, type Goal, type Habit, type Screen } from "../workspace/model";
import { linkTasks } from "./progress";

type Selection = { tasks: string[]; categories: string[] };
export function useLinks(screen: Screen, item: Goal | Habit, kind: "habits" | "goals") {
  const [opened] = useState(screen.data.tasks);
  const [value, change] = useState<Selection>(() => ({
    // Keep hidden links in the baseline if another tab restores a task mid-edit.
    tasks: opened.filter(task => task[kind]?.includes(item.id)).map(task => task.id),
    categories: item.categoryIds ?? [],
  }));
  const stale = value.categories.some(id => !screen.data.categories?.some(c =>
    c.id === id && (c.status === "active" || item.categoryIds?.includes(id))));
  return {
    value, change, stale,
    categoryIds: value.categories.length ? value.categories : undefined,
    taskLinks: () => linkTasks(screen.data.tasks, kind, item.id, value.tasks, opened),
  };
}

export function LinkPicker({ screen, links, kind }: {
  screen: Screen;
  links: ReturnType<typeof useLinks>;
  kind: "habits" | "goals";
}) {
  const { t, locale, data } = screen;
  const { value, change } = links;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<keyof Selection>("tasks");
  const tasks = data.tasks.filter(task => !task.archived);
  const toggle = (key: keyof Selection, id: string) => {
    const ids = value[key];
    change({ ...value, [key]: ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id] });
  };
  const label = t("Link tasks or categories", "اربط مهام أو تصنيفات");
  const labels = { tasks: t("Tasks", "المهام"), categories: t("Categories", "التصنيفات") };
  const chips = [
    ...tasks.filter(task => value.tasks.includes(task.id)).map(task => ({
      id: task.id, text: nameOf(task, locale), icon: ListChecks, key: "tasks" as const,
    })),
    ...value.categories.map(id => ({
      id, text: categoryLabel(t, data.categories?.find(c => c.id === id)), icon: Folder, key: "categories" as const,
    })),
  ];
  return (
    <div className="link-picker field-stack">
      <button className="links-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Link2 size={17} />{label}<ChevronDown size={16} />
      </button>
      {!!chips.length && (
        <div className="selection-chips">
          {chips.map(({ id, text, key, icon: Icon }) => (
            <button type="button" className="selection-chip" key={key + id}
              aria-label={t("Unlink ", "شيل الربط من ") + text} title={text} onClick={() => toggle(key, id)}>
              <Icon size={15} /><bdi>{text}</bdi><X size={15} />
            </button>
          ))}
        </div>
      )}
      {open && (
        <>
          <Segments label={label} value={tab} options={[["tasks", labels.tasks], ["categories", labels.categories]]}
            change={value => setTab(value === "tasks" ? "tasks" : "categories")} />
          <ChoiceList key={tab} multiple t={t} label={labels[tab]} selected={value[tab]}
            choices={tab === "tasks" ? taskChoices(screen, tasks) : categoryChoices(screen, activeCategories(data))}
            choose={id => toggle(tab, id)}
            empty={tab === "tasks" ? t("Add a task in Plan first.", "ضيف مهمة في الخطة الأول.") :
              t("Create a category in Plan first.", "أنشئ تصنيف في الخطة الأول.")} />
          <p className="subtle">
            {kind === "habits" ? t("Focus on a linked task to check in.", "ركّز على مهمة مرتبطة عشان تسجّل العادة.") :
              t("Linked tasks count when completed.", "المهام المرتبطة بتتحسب لما تخلصها.")}{" "}
            {t("Categories include future tasks too. Each match counts once.",
              "التصنيفات بتشمل المهام الجديدة كمان. كل مهمة بتتحسب مرة واحدة.")}
          </p>
        </>
      )}
      {links.stale && <p role="alert">{t("A linked category changed. Remove it or reopen to review.",
        "تصنيف مرتبط اتغيّر. شيل الربط أو افتح تاني للمراجعة.")}</p>}
    </div>
  );
}
