import { useState, type DragEvent } from "react";
import { CheckSquare, ChevronDown, Ellipsis, FolderPlus, LayoutList, List, Plus, Undo2 } from "lucide-react";
import { digits, minute } from "../focus/clock";
import { currentTime } from "../sync/clock-source";
import { equivalent } from "../workspace/changes";
import {
  localDay,
  nameOf,
  newTask,
  type Category,
  type Data,
  type Screen,
  type Task,
} from "../workspace/model";
import { assignCategory, moveCategory, moveTasks, nameKey, tasksByCategory, undoPlan } from "./categories";
import {
  CategoryEditor,
  CategoryMark,
  CategoryOptions,
  categoryLabel,
  colorStyle,
} from "./category-controls";
import { TaskOptions } from "./task-options";
import { taskDrag, TaskRows } from "./task-rows";
import "./planning.css";

const categoryDrag = "application/x-olivepace-category";
type PlanSnapshot = Pick<Data, "tasks" | "categories"> & { clearedSelection?: string };
type Props = {
  screen: Screen;
  edit: (task: Task) => void;
  times: Map<string, number>;
  byCategory: Map<string, number>;
};

export function TaskBoard({ screen, edit, times, byCategory }: Props) {
  const { data, update, t, locale } = screen;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [categoryEditor, setCategoryEditor] = useState<Category | "new" | null>(null);
  const [options, setOptions] = useState<{ task: Task; rows: Task[] } | null>(null);
  const [selection, setSelection] = useState<Set<string>>();
  const [destination, setDestination] = useState("");
  const [undo, setUndo] = useState<{ before: PlanSnapshot; after: PlanSnapshot }>();
  const grouped = data.planView === "categories";
  const inactive = filter === "archived" || filter === "removed";
  const categories = (data.categories ?? []).filter(
    (c) => c.status === "active" || (inactive && c.status === "archived"),
  );
  const filtered =
    categoryFilter === "" || categories.some((c) => c.id === categoryFilter) ? categoryFilter : "all";
  const text = nameKey(query);
  const matches = (value?: string) => nameKey(value ?? "").includes(text);
  const matchesCategory = (c?: Category) =>
    matches(categoryLabel(t, c)) || (!!c?.description && matches(c.description));
  const byId = new Map(categories.map((c) => [c.id, c]));
  const all = data.tasks.filter((task) =>
    filter === "removed"
      ? task.removed
      : filter === "archived"
        ? task.archived && !task.removed
        : !task.archived,
  );
  const tasks = all.filter(
    (task) =>
      (filtered === "all" || (task.categoryId ?? "") === filtered) &&
      (filter !== "open" || !task.done) &&
      (filter !== "done" || task.done) &&
      (!text ||
        matches(nameOf(task, locale)) ||
        matches(task.title) ||
        matchesCategory(byId.get(task.categoryId ?? ""))),
  );
  const selected = tasks.filter((task) => selection?.has(task.id)).map((task) => task.id);
  const destinationValid = !destination || byId.get(destination)?.status === "active";
  const create = (c?: Category) => edit({ ...newTask("", localDay(currentTime())), ...assignCategory(c) });
  const apply = (patch: Partial<Data>, reversible = false) => {
    if (!Object.keys(patch).length) return;
    setUndo(
      reversible
        ? {
            before: {
              tasks: data.tasks,
              categories: data.categories,
              clearedSelection: patch.selected === null ? (data.selected ?? undefined) : undefined,
            },
            after: { tasks: patch.tasks ?? data.tasks, categories: patch.categories ?? data.categories },
          }
        : undefined,
    );
    update(patch);
  };
  const canUndo =
    undo && equivalent(undo.after.tasks, data.tasks) && equivalent(undo.after.categories, data.categories);
  const controls = {
    screen,
    times,
    edit,
    selection,
    taskIndex: new Map(data.tasks.map((task) => [task.id, task])),
    categoryIndex: byId,
    options: (task: Task, rows: Task[]) => setOptions({ task, rows }),
    toggle: (id: string) => {
      const next = new Set(selection);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setSelection(next);
    },
  };
  const drop = (e: DragEvent, id: string) => {
    if (inactive || selection) return;
    const from = e.dataTransfer.getData(categoryDrag);
    const task = e.dataTransfer.getData(taskDrag);
    if (from && id && from !== id && byId.has(from)) {
      e.preventDefault();
      apply(moveCategory(data, from, id, currentTime()));
    } else if (task && tasks.some((row) => row.id === task && (row.categoryId ?? "") !== id)) {
      e.preventDefault();
      apply(moveTasks(data, [task], id, currentTime()), true);
    }
  };
  const visible = tasksByCategory(tasks);
  const totals = tasksByCategory(all);
  const groups = [...categories, undefined].filter((c) => {
    const id = c?.id ?? "";
    if (filtered !== "all" && filtered !== id) return false;
    if (visible.has(id)) return true;
    if (inactive && !(filter === "archived" && c?.status === "archived")) return false;
    return (inactive || filter === "all") && matchesCategory(c);
  });
  return (
    <div className="task-board">
      <div className="op-actions justify-between">
        <h2>
          {t("Tasks", "المهام")}{" "}
          <small>
            {tasks.filter((task) => task.done).length}/{tasks.length}
          </small>
        </h2>
        <button className="text-action" onClick={() => create(!inactive ? byId.get(filtered) : undefined)}>
          <Plus size={17} />
          {t("Add task", "ضيف مهمة")}
        </button>
      </div>
      <div className="op-tabs my-3">
        <button aria-pressed={!grouped} onClick={() => update({ planView: "list" })}>
          <List size={16} />
          {t("List", "قائمة")}
        </button>
        <button aria-pressed={grouped} onClick={() => update({ planView: "categories" })}>
          <LayoutList size={16} />
          {t("Categories", "التصنيفات")}
        </button>
      </div>
      <div className="task-filters">
        <input
          type="search"
          className="op-input"
          value={query}
          maxLength={180}
          dir="auto"
          onChange={(e) => {
            setQuery(e.target.value);
            setSelection(undefined);
          }}
          aria-label={t("Search tasks and categories", "دوّر في المهام والتصنيفات")}
          placeholder={t("Search tasks and categories", "دوّر في المهام والتصنيفات")}
        />
        <select
          name="taskStatus"
          aria-label={t("Task status", "حالة المهمة")}
          className="op-input"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setSelection(undefined);
            setCategoryFilter("all");
          }}
        >
          <option value="all">{t("All tasks", "كل المهام")}</option>
          <option value="open">{t("Open", "مفتوحة")}</option>
          <option value="done">{t("Done", "خلصت")}</option>
          <option value="archived">{t("Archived", "الأرشيف")}</option>
          <option value="removed">{t("Removed", "المحذوفات")}</option>
        </select>
        <select
          name="filterCategory"
          aria-label={t("Filter by category", "فلتر حسب التصنيف")}
          className="op-input"
          value={filtered}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setSelection(undefined);
          }}
        >
          <option value="all">{t("All categories", "كل التصنيفات")}</option>
          <option value="">{categoryLabel(t)}</option>
          {categories.map((c) => (
            <option value={c.id} key={c.id}>
              {categoryLabel(t, c)}
            </option>
          ))}
        </select>
      </div>
      <div className="op-actions justify-between my-2">
        <button className="text-action" onClick={() => setCategoryEditor("new")}>
          <FolderPlus size={17} />
          {t("New category", "تصنيف جديد")}
        </button>
        {!inactive && (!!tasks.length || selection) && (
          <button
            className="text-action"
            aria-pressed={!!selection}
            onClick={() => {
              setSelection(selection ? undefined : new Set());
              setDestination("");
            }}
          >
            <CheckSquare size={16} />
            {selection ? t("Cancel", "إلغاء") : t("Select tasks", "اختار مهام")}
          </button>
        )}
        {inactive && !grouped && (
          <button className="text-action" onClick={() => update({ planView: "categories" })}>
            {t("Manage categories", "نظّم التصنيفات")}
          </button>
        )}
      </div>
      {selection && (
        <div className="bulk-move op-actions">
          <button
            className="text-action"
            onClick={() =>
              setSelection(new Set(selected.length === tasks.length ? [] : tasks.map((i) => i.id)))
            }
          >
            {selected.length === tasks.length
              ? t("Clear selection", "شيل التحديد")
              : t("Select all", "اختار الكل")}{" "}
            · {selected.length}
          </button>
          <select
            className="op-input"
            name="bulkDestination"
            aria-label={t("Destination category", "التصنيف الجديد")}
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          >
            <CategoryOptions screen={screen} />
          </select>
          <button
            className="op-primary"
            disabled={!selected.length || !destinationValid}
            onClick={() => {
              apply(moveTasks(data, selected, destination, currentTime()), true);
              setSelection(undefined);
            }}
          >
            {t("Move selected", "انقل المحدد")}
          </button>
        </div>
      )}
      {canUndo && (
        <div className="op-actions justify-between" role="status">
          <span>{t("Plan updated", "الخطة اتعدّلت")}</span>
          <button className="text-action" onClick={() => apply(undoPlan(data, undo.before, currentTime()))}>
            <Undo2 size={16} />
            {t("Undo", "تراجع")}
          </button>
        </div>
      )}
      {!grouped && <TaskRows {...controls} items={tasks} />}
      {grouped && groups.length === 0 && (
        <p className="subtle py-4">{t("No matching categories.", "مفيش تصنيفات مطابقة.")}</p>
      )}
      {grouped &&
        groups.map((category) => {
          const id = category?.id ?? "";
          const name = categoryLabel(t, category);
          const rows = visible.get(id) ?? [];
          const group = totals.get(id) ?? [];
          const done = group.filter((task) => task.done).length;
          const ms = byCategory.get(id) ?? 0;
          const time =
            ms % minute === 0 ? (ms / minute).toLocaleString(locale) + t(" min", " د") : digits(ms);
          const expanded = !collapsed.includes(id);
          return (
            <section
              className="category-section"
              key={id}
              data-category={id}
              style={colorStyle(category?.color)}
              onDragOver={(e) => {
                if (
                  !inactive &&
                  !selection &&
                  (e.dataTransfer.types.includes(taskDrag) ||
                    (id && e.dataTransfer.types.includes(categoryDrag)))
                )
                  e.preventDefault();
              }}
              onDrop={(e) => drop(e, id)}
            >
              <div
                className="category-heading"
                draggable={!!category && !inactive && !selection}
                onDragStart={(e) => {
                  if (!category) return;
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData(categoryDrag, category.id);
                }}
              >
                <h3>
                  <button
                    className="category-title"
                    aria-expanded={expanded}
                    onClick={() =>
                      setCollapsed(expanded ? [...collapsed, id] : collapsed.filter((key) => key !== id))
                    }
                  >
                    <CategoryMark category={category} />
                    <span>
                      <bdi>{name}</bdi>
                      <small>
                        {done}/{group.length} · {t("Focused", "تركيز")} <bdi>{time}</bdi>
                      </small>
                    </span>
                    <ChevronDown size={16} />
                  </button>
                </h3>
                {!inactive && (
                  <button
                    className="icon-button"
                    aria-label={t("Add task to ", "ضيف مهمة لـ ") + name}
                    onClick={() => create(category)}
                  >
                    <Plus size={17} />
                  </button>
                )}
                {category && (
                  <button
                    className="icon-button"
                    aria-label={t("Category options for ", "اختيارات تصنيف ") + name}
                    onClick={() => setCategoryEditor(category)}
                  >
                    <Ellipsis size={19} />
                  </button>
                )}
              </div>
              <progress
                aria-label={t("Completed in ", "اللي خلص في ") + name}
                max={Math.max(1, group.length)}
                value={done}
              />
              {expanded && (
                <>
                  {category?.description && (
                    <p className="meta category-description" dir="auto">
                      {category.description}
                    </p>
                  )}
                  <TaskRows {...controls} items={rows} grouped />
                </>
              )}
            </section>
          );
        })}
      {categoryEditor && (
        <CategoryEditor
          screen={screen}
          original={categoryEditor === "new" ? undefined : categoryEditor}
          close={() => setCategoryEditor(null)}
          apply={(patch, reversible) => {
            if (categoryEditor === "new") {
              update({ ...patch, planView: "categories" });
              setFilter("all");
              setCategoryFilter("all");
              setQuery("");
            } else apply(patch, reversible);
          }}
        />
      )}
      {options && (
        <TaskOptions screen={screen} {...options} close={() => setOptions(null)} edit={edit} apply={apply} />
      )}
    </div>
  );
}
