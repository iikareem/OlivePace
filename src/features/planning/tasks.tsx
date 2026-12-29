import { useDraft } from "../workspace/use-draft";
import { currentTime } from "../sync/clock-source";
import { useState } from "react";
import { Plus, Archive } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { minute, totalTime } from "../focus/clock";
import {
  allIntervals,
  localDay,
  nameOf,
  newTask,
  type Category,
  type Screen,
  type Task,
} from "../workspace/model";
import { recurring } from "./planning";
import {
  activeCategories,
  assignCategory,
  categoryColors,
  isFallback,
  nameKey,
  resolveTaskCategory,
  taskChanges,
  taskState,
} from "./categories";
import { CategoryStyle, fallbackLabel } from "./category-controls";
import { TaskBoard } from "./task-board";
import { TaskRows } from "./task-rows";

export function TaskEditor({ screen, task, close }: { screen: Screen; task: Task; close: () => void }) {
  const { data, t, update, locale, now } = screen;
  const { existing, merge, canRemove, conflict } = useDraft(task, data.tasks, t);
  const parents = data.tasks.some((item) => item.parent === task.id)
    ? []
    : data.tasks.filter(
        (item) => !item.parent && item.id !== task.id && (!item.archived || item.id === task.parent),
      );
  const [confirm, setConfirm] = useState(false);
  const [repeat, setRepeat] = useState(task.repeat ?? "");
  const [label, setLabel] = useState(task.category);
  const [style, setStyle] = useState<Pick<Category, "icon" | "color">>({
    icon: "folder",
    color: categoryColors[(data.categories?.length ?? 0) % categoryColors.length]!,
  });
  const [unavailable, setUnavailable] = useState(false);
  const [initialCategories] = useState(data.categories);
  const categories = activeCategories(data);
  const match = categories.find((c) => nameKey(c.name) === nameKey(label));
  const actual = Math.floor(totalTime(allIntervals(data, now).filter((i) => i.taskId === task.id)) / minute);
  const archive = () => {
    if (!confirm) return setConfirm(true);
    if (!canRemove()) return;
    update(taskState(data, task.id, "archive"));
    close();
  };
  return (
    <Dialog
      title={existing ? t("Edit task", "عدّل المهمة") : t("Add task", "ضيف مهمة")}
      close={close}
      closeLabel={t("Close", "اقفل")}
    >
      <form
        className="op-form"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const read = (key: string) => String(form.get(key) ?? "").trim();
          const title = read("title");
          if (!title) return;
          const at = currentTime();
          const originally = initialCategories?.find(
            (c) => c.status === "active" && nameKey(c.name) === nameKey(label),
          );
          const choice = resolveTaskCategory(data, label, at, style);
          if (!choice || (originally && originally.id !== choice.category?.id)) return setUnavailable(true);
          const changed = merge({
            ...task,
            ...(title !== nameOf(task, locale) ? { title, ar: undefined } : {}),
            date: read("date"),
            dueTime: read("time") || undefined,
            minutes: Number(read("minutes")),
            priority: Number(read("priority")),
            ...assignCategory(choice.category),
            repeat: (read("repeat") as Task["repeat"]) || undefined,
            parent: read("parent") || undefined,
            queued: form.has("queue"),
            habits: [
              ...form.getAll("habit").map(String),
              ...data.habits.filter(h => h.archived && task.habits?.includes(h.id)).map(h => h.id),
            ],
            goals: form.getAll("goal").map(String),
          });
          if (!changed) return;
          const tasks = existing
            ? data.tasks.map((item) => (item.id === task.id ? changed : item))
            : [changed, ...data.tasks];
          update({ ...choice.patch, ...taskChanges(data, recurring(tasks, localDay(at)), at) });
          close();
        }}
      >
        <label>
          {t("Task name", "اسم المهمة")}
          <input name="title" required maxLength={180} defaultValue={nameOf(task, locale)} />
        </label>
        <div className="form-grid">
          <label>
            {t("Due date", "التاريخ")}
            <input
              name="date"
              type="date"
              min="1900-01-01"
              max="9998-12-31"
              required={!!repeat}
              defaultValue={task.date}
            />
          </label>
          <label>
            {t("Due time", "الوقت")}
            <input name="time" type="time" defaultValue={task.dueTime} />
          </label>
          <label>
            {t("Estimate (min)", "المتوقع بالدقيقة")}
            <input name="minutes" type="number" min={0} max={100000} defaultValue={task.minutes} />
          </label>
          <label>
            {t("Priority", "الأولوية")}
            <select name="priority" defaultValue={task.priority}>
              <option value="0">{t("Low", "قليلة")}</option>
              <option value="1">{t("Medium", "متوسطة")}</option>
              <option value="2">{t("High", "عالية")}</option>
            </select>
          </label>
          {!task.template && (
            <label>
              {t("Repeat", "التكرار")}
              <select name="repeat" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
                <option value="">{t("Never", "من غير تكرار")}</option>
                <option value="daily">{t("Daily", "كل يوم")}</option>
                <option value="weekly">{t("Weekly", "كل أسبوع")}</option>
              </select>
            </label>
          )}
        </div>
        <label>
          {t("Category", "التصنيف")}
          <input
            name="category"
            list="task-categories"
            dir="auto"
            autoComplete="off"
            value={label}
            placeholder={fallbackLabel(t)}
            maxLength={60}
            onChange={(e) => {
              setLabel(e.target.value);
              setUnavailable(false);
            }}
          />
          <datalist id="task-categories">
            {categories.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
          <small>
            {t(
              "Choose a category or type a new name. Clear to unassign.",
              "اختار تصنيف أو اكتب اسم جديد. امسح الاسم علشان تشيل التصنيف.",
            )}
          </small>
        </label>
        {unavailable && (
          <p role="alert">
            {t(
              "This category changed or is archived. Pick another or restore it in Plan.",
              "التصنيف اتغيّر أو اتأرشف. اختار غيره أو رجّعه من الخطة.",
            )}
          </p>
        )}
        {!isFallback(label) && !match && !unavailable && (
          <details>
            <summary>{t("New category · color and icon", "تصنيف جديد · اللون والأيقونة")}</summary>
            <CategoryStyle t={t} draft={style} change={(change) => setStyle({ ...style, ...change })} />
          </details>
        )}
        {parents.length > 0 && (
          <label>
            {t("Parent task", "المهمة الأساسية")}
            <select name="parent" defaultValue={task.parent ?? ""}>
              <option value="">{t("None", "مفيش")}</option>
              {parents.map((item) => (
                <option value={item.id} key={item.id}>
                  {nameOf(item, locale)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="inline-check">
          <input type="checkbox" name="queue" defaultChecked={task.queued} />
          {t("Add to focus queue", "ضيف لطابور التركيز")}
        </label>
        {(
          [
            [
              "habit",
              data.habits.filter((h) => !h.archived),
              t("Linked habits", "العادات المرتبطة"),
              task.habits,
            ],
            ["goal", data.goals, t("Linked goals", "الأهداف المرتبطة"), task.goals],
          ] as const
        ).map(
          ([key, items, title, linked]) =>
            items.length > 0 && (
              <fieldset key={key}>
                <legend>{title}</legend>
                {items.map((item) => (
                  <label className="inline-check" key={item.id}>
                    <input
                      name={key}
                      type="checkbox"
                      value={item.id}
                      defaultChecked={linked?.includes(item.id)}
                    />
                    {nameOf(item, locale)}
                  </label>
                ))}
              </fieldset>
            ),
        )}
        {existing && (
          <p className="subtle">
            {t("Focused so far", "وقت التركيز")} · {actual} {t("min", "د")}
          </p>
        )}
        {conflict}
        <div className="op-actions justify-between">
          <button className="op-primary">{t("Save task", "احفظ المهمة")}</button>
          {existing && (
            <button className="text-action danger" type="button" onClick={archive}>
              <Archive size={16} />
              {confirm ? t("Confirm archive", "أكّد الأرشفة") : t("Archive", "أرشفة")}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function TaskList({
  screen,
  today = false,
  queue = false,
}: {
  screen: Screen;
  today?: boolean;
  queue?: boolean;
}) {
  const { data, t, now } = screen;
  const day = localDay(now);
  const [editor, setEditor] = useState<Task | null>(null);
  const items = data.tasks.filter(
    (task) =>
      !task.archived &&
      (!queue || (task.queued && !task.done)) &&
      (!today || task.date === day || (!task.done && task.date && task.date < day)),
  );
  const times = new Map<string, number>();
  const byCategory = new Map<string, number>();
  for (const span of allIntervals(data, now)) {
    if (span.taskId) times.set(span.taskId, (times.get(span.taskId) ?? 0) + span.to - span.from);
    const key = span.categoryId ?? "";
    byCategory.set(key, (byCategory.get(key) ?? 0) + span.to - span.from);
  }
  return (
    <section className="op-panel">
      {today || queue ? (
        <>
          <div className="op-row justify-between">
            <h2>
              {today ? t("Today’s tasks", "مهام النهارده") : t("Focus queue", "طابور التركيز")}{" "}
              {!queue && (
                <small>
                  {items.filter((i) => i.done).length}/{items.length}
                </small>
              )}
            </h2>
            <button className="text-action" onClick={() => setEditor({ ...newTask("", day), queued: queue })}>
              <Plus size={17} />
              {t("Add task", "ضيف مهمة")}
            </button>
          </div>
          <TaskRows screen={screen} items={items} times={times} edit={setEditor} today={today} />
        </>
      ) : (
        <TaskBoard screen={screen} times={times} byCategory={byCategory} edit={setEditor} />
      )}
      {editor && <TaskEditor key={editor.id} screen={screen} task={editor} close={() => setEditor(null)} />}
    </section>
  );
}
