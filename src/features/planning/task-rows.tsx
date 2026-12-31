import { Check, Ellipsis, Flag, PinOff, Play } from "lucide-react";
import { pinForToday } from "./planning";
import { startFocus } from "../focus/actions";
import { minute } from "../focus/clock";
import { currentTime } from "../sync/clock-source";
import { localDay, nameOf, type Category, type Screen, type Task } from "../workspace/model";
import { reorderTasks, taskState, toggleDone } from "./categories";
import { categoryLabel, colorStyle } from "./category-controls";

export const taskDrag = "application/x-olivepace-task";

type RowsProps = {
  screen: Screen;
  items: Task[];
  times: Map<string, number>;
  edit: (task: Task) => void;
  today?: boolean;
  grouped?: boolean;
  options?: (task: Task, rows: Task[]) => void;
  selection?: Set<string>;
  toggle?: (id: string) => void;
  taskIndex?: Map<string, Task>;
  categoryIndex?: Map<string, Category>;
};

export function TaskRows({
  screen,
  items,
  times,
  edit,
  today,
  grouped,
  options,
  selection,
  toggle,
  taskIndex,
  categoryIndex,
}: RowsProps) {
  const { data, t, now, locale, update, go } = screen;
  const day = localDay(now);
  if (!items.length) return <p className="subtle py-3">{t("No tasks here yet.", "مفيش مهام هنا لسه.")}</p>;
  const byId = taskIndex ?? new Map(data.tasks.map((item) => [item.id, item]));
  const categories = categoryIndex ?? new Map(data.categories?.map((c) => [c.id, c]));
  return items.map((task) => {
    const title = nameOf(task, locale);
    const parent = task.parent && byId.get(task.parent);
    const category = task.categoryId ? categories.get(task.categoryId) : undefined;
    const actual = Math.floor((times.get(task.id) ?? 0) / minute);
    const archived = !!task.archived;
    const movable = !!options && !archived && !selection;
    return (
      <div
        key={task.id}
        className="list-line task-line"
        draggable={movable}
        data-task={task.id}
        onDragStart={(e) => {
          if (!movable) return;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData(taskDrag, task.id);
        }}
        onDragOver={(e) => {
          if (movable && e.dataTransfer.types.includes(taskDrag)) e.preventDefault();
        }}
        onDrop={(e) => {
          const id = e.dataTransfer.getData(taskDrag);
          if (!movable || !items.some((item) => item.id === id)) return;
          e.preventDefault();
          e.stopPropagation();
          if (id !== task.id) update(reorderTasks(data, items, id, task.id));
        }}
      >
        {selection ? (
          <label className="select-task">
            <input
              type="checkbox"
              aria-label={t("Select ", "اختار ") + title}
              checked={selection.has(task.id)}
              onChange={() => toggle?.(task.id)}
            />
          </label>
        ) : (
          !archived && (
            <button
              role="checkbox"
              aria-checked={task.done}
              aria-label={title}
              className="check-box"
              onClick={() => update(toggleDone(data, task.id, day))}
            >
              <span>{task.done && <Check size={15} />}</span>
            </button>
          )
        )}
        <button className="item-copy item-link" disabled={archived} onClick={() => edit(task)}>
          <span className={task.done ? "line-through subtle" : ""}>
            {task.priority === 2 && !task.done && (
              <Flag aria-label={t("High priority", "أولوية عالية")} size={13} className="flag" />
            )}
            {title}
          </span>
          <span className="meta">
            {!grouped && category && <span className="category-dot" style={colorStyle(category.color)} />}
            {[
              !grouped && categoryLabel(t, category),
              parent && nameOf(parent, locale),
              task.minutes > 0 && task.minutes + t(" min", " د"),
              actual > 0 && actual + t(" min focused", " د تركيز"),
              (options || task.date < day || (today && task.pinnedOn === day)) && task.date,
              task.dueTime,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </button>
        {today && task.pinnedOn === day && (
          <button className="icon-button pin-action" aria-label={t("Unpin ", "شيل التثبيت عن ") + title}
            title={t("Unpin from Today", "شيل التثبيت من النهارده")}
            onClick={() => update({ tasks: pinForToday(data.tasks, [task.id], null) })}>
            <PinOff size={16} />
          </button>
        )}
        {archived ? (
          category?.status === "archived" ? (
            <small>{t("Restore category first", "رجّع التصنيف الأول")}</small>
          ) : (
            <button className="text-action" onClick={() => update(taskState(data, task.id, "restore"))}>
              {t("Restore task", "رجّع المهمة")}
            </button>
          )
        ) : (
          !selection && (
            <>
              {!task.done && (
                <button
                  className="icon-button task-play"
                  aria-label={t("Focus on ", "ركّز على ") + title}
                  onClick={() => {
                    update(startFocus(data, task.id, currentTime()));
                    if (!today || data.layouts) go("focus");
                  }}
                >
                  <Play size={16} fill={task.id === data.clock?.taskId ? "currentColor" : "none"} />
                </button>
              )}
              {options && (
                <button
                  className="icon-button"
                  aria-label={t("Task options for ", "اختيارات مهمة ") + title}
                  onClick={() => options(task, items)}
                >
                  <Ellipsis size={19} />
                </button>
              )}
            </>
          )
        )}
      </div>
    );
  });
}
