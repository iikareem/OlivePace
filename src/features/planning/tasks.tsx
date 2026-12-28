import { useDraft } from "../workspace/use-draft";
import { currentTime } from "../sync/clock-source";
import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Flag, ListPlus, Play, Plus, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { minute, totalTime } from "../focus/clock";
import { startFocus } from "../focus/actions";
import { allIntervals, localDay, nameOf, newTask, type Screen, type Task } from "../workspace/model";
import { recurring, reorder } from "./planning";

export function TaskEditor({ screen, task, close }: { screen: Screen; task: Task; close: () => void }) {
  const { data, t, update, locale, now } = screen;
  const { existing, merge, canRemove, conflict } = useDraft(task, data.tasks, t);
  const parents = data.tasks.some((item) => item.parent === task.id)
    ? []
    : data.tasks.filter((item) => !item.parent && item.id !== task.id && !item.archived);
  const [confirm, setConfirm] = useState(false);
  const [repeat, setRepeat] = useState(task.repeat ?? "");
  const actual = Math.floor(
    totalTime(allIntervals(data, now).filter((i) => i.taskId === task.id)) / minute,
  );
  const archive = () => {
    if (!confirm) return setConfirm(true);
    if (!canRemove()) return;
    const tasks = data.tasks.map((item) =>
      item.id === task.id
        ? { ...item, archived: true, queued: false }
        : item.parent === task.id
          ? { ...item, parent: undefined }
          : item,
    );
    update({
      tasks,
      selected: data.selected === task.id && data.clock?.taskId !== task.id ? null : data.selected,
    });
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
          const changed = merge({
            ...task,
            ...(title !== nameOf(task, locale) ? { title, ar: undefined } : {}),
            date: read("date"),
            dueTime: read("time") || undefined,
            minutes: Number(read("minutes")),
            priority: Number(read("priority")),
            category: read("category"),
            repeat: (read("repeat") as Task["repeat"]) || undefined,
            parent: read("parent") || undefined,
            queued: form.has("queue"),
            habits: form.getAll("habit").map(String),
            goals: form.getAll("goal").map(String),
          });
          if (!changed) return;
          const tasks = existing
            ? data.tasks.map((item) => (item.id === task.id ? changed : item))
            : [changed, ...data.tasks];
          update({ tasks: recurring(tasks, localDay(now)) });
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
          <label>
            {t("Category", "التصنيف")}
            <input name="category" list="task-categories" defaultValue={task.category} maxLength={60} />
            <datalist id="task-categories">
              {[...new Set(data.tasks.map((i) => i.category))].filter(Boolean).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </datalist>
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
              <Trash2 size={16} />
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
  const { data, update, t, now, locale, go } = screen;
  const day = localDay(now);
  const [editor, setEditor] = useState<Task | null>(null);
  const [filter, setFilter] = useState("all");
  const full = !today && !queue;
  const items = data.tasks.filter(
    (task) =>
      !task.archived &&
      (!queue || (task.queued && !task.done)) &&
      (!today || task.date === day || (!task.done && task.date && task.date < day)) &&
      (filter === "all" || (filter === "done" ? task.done : !task.done)),
  );
  const actualByTask = new Map<string, number>();
  for (const i of allIntervals(data, now))
    if (i.taskId) actualByTask.set(i.taskId, (actualByTask.get(i.taskId) ?? 0) + i.to - i.from);
  const byId = new Map(data.tasks.map((item) => [item.id, item]));
  const create = (parent?: string) => setEditor({ ...newTask("", day), parent, queued: queue });
  const title = today
    ? t("Today’s tasks", "مهام النهارده")
    : queue
      ? t("Focus queue", "طابور التركيز")
      : t("Tasks", "المهام");
  return (
    <section className="op-panel">
      <div className="op-row justify-between">
        <h2>
          {title}{" "}
          {!queue && (
            <small>
              {items.filter((i) => i.done).length}/{items.length}
            </small>
          )}
        </h2>
        <button className="text-action" onClick={() => create()}>
          <Plus size={17} />
          {t("Add task", "ضيف مهمة")}
        </button>
      </div>
      {full && (
        <div className="op-tabs my-3">
          {[
            ["all", t("All", "الكل")],
            ["open", t("Open", "مفتوحة")],
            ["done", t("Done", "خلصت")],
          ].map(([id, label]) => (
            <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id!)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {!items.length && <p className="subtle py-4">{t("No tasks here yet.", "مفيش مهام هنا لسه.")}</p>}
      {items.map((task, index) => {
        const parent = task.parent && byId.get(task.parent);
        const actual = Math.floor((actualByTask.get(task.id) ?? 0) / minute);
        const move = (step: -1 | 1) => {
          const ordered = reorder(items, task.id, step);
          let pos = 0;
          update({ tasks: data.tasks.map((item) => (items.includes(item) ? ordered[pos++]! : item)) });
        };
        return (
          <div key={task.id} className="list-line task-line">
            <button
              role="checkbox"
              aria-checked={task.done}
              aria-label={nameOf(task, locale)}
              className="check-box"
              onClick={() =>
                update({
                  tasks: data.tasks.map((item) =>
                    item.id === task.id
                      ? { ...item, done: !task.done, completed: task.done ? undefined : day }
                      : item,
                  ),
                })
              }
            >
              <span>{task.done && <Check size={15} />}</span>
            </button>
            <button className="item-copy item-link" onClick={() => setEditor(task)}>
              <span className={task.done ? "line-through subtle" : ""}>
                {task.priority === 2 && !task.done && (
                  <Flag aria-label={t("High priority", "أولوية عالية")} size={13} className="flag" />
                )}
                {nameOf(task, locale)}
              </span>
              <span className="meta">
                {[
                  parent && nameOf(parent, locale),
                  task.category,
                  task.minutes > 0 && task.minutes + t(" min", " د"),
                  actual > 0 && actual + t(" min focused", " د تركيز"),
                  (full || task.date < day) && task.date,
                  task.dueTime,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </button>
            {!task.done && (
              <button
                className="icon-button task-play"
                aria-label={t("Focus on ", "ركّز على ") + nameOf(task, locale)}
                onClick={() => {
                  update(startFocus(data, task.id, currentTime()));
                  if (!today || data.layouts) go("focus");
                }}
              >
                <Play size={16} fill={task.id === data.clock?.taskId ? "currentColor" : "none"} />
              </button>
            )}
            {full && (
              <div className="task-tools">
                {!parent && (
                  <button
                    className="icon-button"
                    aria-label={t("Add subtask", "ضيف مهمة فرعية")}
                    onClick={() => create(task.id)}
                  >
                    <ListPlus size={17} />
                  </button>
                )}
                <button
                  className="icon-button"
                  aria-label={t("Move up", "طلّع لفوق")}
                  disabled={!index}
                  onClick={() => move(-1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  className="icon-button"
                  aria-label={t("Move down", "نزّل لتحت")}
                  disabled={index === items.length - 1}
                  onClick={() => move(1)}
                >
                  <ArrowDown size={16} />
                </button>
              </div>
            )}
          </div>
        );
      })}
      {editor && <TaskEditor screen={screen} task={editor} close={() => setEditor(null)} />}
    </section>
  );
}
