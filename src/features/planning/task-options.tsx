import { useState } from "react";
import { Archive, ArrowDown, ArrowUp, Copy, ListPlus, Pencil, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { currentTime } from "../sync/clock-source";
import { equivalent } from "../workspace/changes";
import { localDay, nameOf, newTask, type Data, type Screen, type Task } from "../workspace/model";
import { assignCategory, duplicateTask, moveTasks, reorderTasks, taskState } from "./categories";
import { CategoryOptions } from "./category-controls";

export function TaskOptions({
  screen,
  task,
  rows,
  close,
  edit,
  apply,
}: {
  screen: Screen;
  task: Task;
  rows: Task[];
  close: () => void;
  edit: (task: Task) => void;
  apply: (patch: Partial<Data>, undo?: boolean) => void;
}) {
  const { data, t, locale } = screen;
  const [confirm, setConfirm] = useState<"remove" | "archive" | null>(null);
  const [destination, setDestination] = useState(task.categoryId ?? "");
  const [snapshot] = useState(data.tasks);
  const stale = !equivalent(snapshot, data.tasks);
  const index = rows.indexOf(task);
  const category = data.categories?.find((c) => c.id === task.categoryId);
  const change = (patch: Partial<Data>, undo = false) => {
    if (stale) return;
    apply(patch, undo);
    close();
  };
  const open = (draft: Task) => {
    close();
    edit(draft);
  };
  return (
    <Dialog title={nameOf(task, locale)} close={close} closeLabel={t("Close", "اقفل")}>
      {stale ? (
        <p role="alert" className="mt-4">
          {t("Tasks changed. Reopen to review.", "المهام اتغيّرت. افتح تاني للمراجعة.")}
        </p>
      ) : confirm ? (
        <div className="op-form">
          <p>
            {t(
              "Focus history, linked work and subtasks are kept. You can restore the task in Plan.",
              "سجل التركيز والروابط والمهام الفرعية هيفضلوا موجودين. تقدر ترجّع المهمة من الخطة.",
            )}
          </p>
          <div className="op-actions">
            <button
              className="op-secondary danger"
              onClick={() => change(taskState(data, task.id, confirm), true)}
            >
              {confirm === "remove"
                ? t("Confirm removal", "أكّد المسح")
                : t("Confirm archive", "أكّد الأرشفة")}
            </button>
            <button className="text-action" onClick={close}>
              {t("Cancel", "إلغاء")}
            </button>
          </div>
        </div>
      ) : (
        <div className="op-form">
          <div className="op-actions">
            <button className="text-action" onClick={() => open(task)}>
              <Pencil size={16} />
              {t("Edit task", "عدّل المهمة")}
            </button>
            <button className="text-action" onClick={() => open(duplicateTask(task))}>
              <Copy size={16} />
              {t("Duplicate", "اعمل نسخة")}
            </button>
            {!task.parent && (
              <button
                className="text-action"
                onClick={() =>
                  open({
                    ...newTask("", localDay(currentTime())),
                    ...assignCategory(category),
                    parent: task.id,
                  })
                }
              >
                <ListPlus size={17} />
                {t("Add subtask", "ضيف مهمة فرعية")}
              </button>
            )}
          </div>
          <div className="op-actions">
            {([-1, 1] as const).map((step) => {
              const target = rows[index + step];
              const Icon = step === -1 ? ArrowUp : ArrowDown;
              return (
                <button
                  key={step}
                  className="op-secondary"
                  disabled={!target}
                  onClick={() => change(reorderTasks(data, rows, task.id, target!.id))}
                >
                  <Icon size={16} />
                  {step === -1 ? t("Move up", "طلّع لفوق") : t("Move down", "نزّل لتحت")}
                </button>
              );
            })}
          </div>
          <label>
            {t("Move to category", "انقل لتصنيف")}
            <select
              name="taskDestination"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            >
              <CategoryOptions screen={screen} />
            </select>
          </label>
          <button
            className="op-primary"
            disabled={
              destination === (task.categoryId ?? "") ||
              (!!destination && !data.categories?.some((c) => c.id === destination && c.status === "active"))
            }
            onClick={() => change(moveTasks(data, [task.id], destination, currentTime()), true)}
          >
            {t("Move task", "انقل المهمة")}
          </button>
          <div className="op-actions justify-between">
            <button className="text-action" onClick={() => setConfirm("archive")}>
              <Archive size={16} />
              {t("Archive", "أرشفة")}
            </button>
            <button className="text-action danger" onClick={() => setConfirm("remove")}>
              <Trash2 size={16} />
              {t("Remove task", "امسح المهمة")}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
