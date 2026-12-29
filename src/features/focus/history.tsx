import { useDraft } from "../workspace/use-draft";
import { currentTime } from "../sync/clock-source";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { digits, minute, pauseClock, totalTime, type Interval } from "./clock";
import { habitSources, localDay, nameOf, timeOf, type Entry, type Screen } from "../workspace/model";
import { assignCategory } from "../planning/categories";
import { CategoryOptions, categoryLabel } from "../planning/category-controls";

function localValue(ms: number) {
  return new Date(ms - new Date(ms).getTimezoneOffset() * minute).toISOString().slice(0, 19);
}

export function overlaps(a: Interval, b: Interval) {
  return a.from < b.to && b.from < a.to;
}

function EntryForm({ screen, entry, close }: { screen: Screen; entry: Entry; close: () => void }) {
  const { t, locale, data, update, now } = screen;
  const [rows, setRows] = useState(entry.intervals);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const { existing, merge, conflict, canRemove } = useDraft(entry, data.history, t);
  const others = data.history.filter((item) => item.id !== entry.id);
  const apply = (index: number, change: Partial<Interval>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...change } : r)));
  return (
    <Dialog
      title={existing ? t("Edit focus session", "عدّل الجلسة") : t("Log focus time", "سجّل وقت تركيز")}
      close={close}
      closeLabel={t("Close", "اقفل")}
    >
      <form
        className="op-form"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const intervals = [...rows].sort((a, b) => a.from - b.from);
          const otherIntervals = others.flatMap((i) => i.intervals);
          if (data.clock?.phase === "focus")
            otherIntervals.push(...pauseClock(data.clock, currentTime()).intervals);
          if (
            intervals.some(
              (r, i) =>
                r.from < 0 ||
                !(r.to > r.from) ||
                r.to > currentTime() ||
                (i > 0 && overlaps(intervals[i - 1]!, r)) ||
                otherIntervals.some((r2) => overlaps(r, r2)),
            )
          ) {
            setError(
              t(
                "Choose past, non-overlapping times with the end after the start.",
                "اختار أوقات فاتت من غير تداخل، والنهاية بعد البداية.",
              ),
            );
            return;
          }
          const finished = intervals.at(-1)!.to;
          const originalTasks = new Set(entry.intervals.map((i) => i.taskId));
          const sameTasks =
            intervals.every((i) => originalTasks.has(i.taskId)) &&
            entry.intervals.every((i) => intervals.some((r) => r.taskId === i.taskId));
          const changed = merge({
            ...entry,
            intervals,
            finished,
            day: existing && finished === entry.finished ? entry.day : localDay(finished - 1),
            note: String(form.get("note")).trim(),
            activity: String(form.get("activity")).trim(),
            rating: Number(form.get("rating")) || undefined,
            habitIds: existing && sameTasks ? entry.habitIds : habitSources(data.tasks, intervals, data.habits),
          });
          if (!changed) return;
          update({ history: [...others, changed].sort((a, b) => b.finished - a.finished) });
          close();
        }}
      >
        {rows.map((row, index) => (
          <fieldset className="op-stack allocation" key={index}>
            <label>
              {t("Task", "المهمة")}
              <select
                value={row.taskId ?? ""}
                onChange={(e) => {
                  const task = data.tasks.find((i) => i.id === e.target.value);
                  apply(index, { taskId: task?.id ?? null, category: task?.category, categoryId: task?.categoryId });
                }}
              >
                <option value="">{t("Unassigned", "من غير مهمة")}</option>
                {data.tasks
                  .filter((task) => !task.archived || task.id === row.taskId)
                  .map((task) => (
                    <option key={task.id} value={task.id}>
                      {nameOf(task, locale)}{task.category && " · " + task.category}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {t("Recorded category", "التصنيف المسجّل")}
              <select name={"category" + index} value={row.categoryId ?? ""} onChange={(e) =>
                apply(index, assignCategory(data.categories?.find((c) => c.id === e.target.value)))}>
                <CategoryOptions screen={screen} current={row.categoryId} />
              </select>
            </label>
            {(["from", "to"] as const).map((key) => (
              <label key={key}>
                {key === "from" ? t("From", "من") : t("To", "لحد")}
                <input
                  type="datetime-local"
                  min={localValue(0)}
                  name={key + index}
                  max={localValue(now)}
                  step="1"
                  required
                  value={Number.isFinite(row[key]) ? localValue(row[key]) : ""}
                  onChange={(e) => apply(index, { [key]: +new Date(e.target.value) })}
                />
              </label>
            ))}
            <div className="op-row justify-between">
              <button
                type="button"
                className="text-action"
                disabled={!(row.to - row.from >= 2000)}
                onClick={() => {
                  const mid = Math.round((row.from + row.to) / 2000) * 1000;
                  setRows([
                    ...rows.slice(0, index),
                    { ...row, to: mid },
                    { ...row, from: mid },
                    ...rows.slice(index + 1),
                  ]);
                }}
              >
                {t("Split interval", "قسّم الفترة")}
              </button>
              {rows.length > 1 && (
                <button
                  type="button"
                  className="text-action danger"
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                >
                  {t("Remove", "امسح")}
                </button>
              )}
            </div>
          </fieldset>
        ))}
        <label>
          {t("Activity category", "تصنيف النشاط")}
          <input name="activity" maxLength={60} defaultValue={entry.activity} />
        </label>
        <label>
          {t("Next step or note", "الخطوة الجاية أو ملاحظة")}
          <textarea name="note" maxLength={1000} defaultValue={entry.note} />
        </label>
        <label>
          {t("Focus quality", "جودة التركيز")}
          <select name="rating" defaultValue={entry.rating ?? ""}>
            <option value="">{t("Unrated", "من غير تقييم")}</option>
            {[1, 2, 3, 4, 5].map((i) => (
              <option key={i} value={i}>
                {i} / 5
              </option>
            ))}
          </select>
        </label>
        {conflict}
        {error && <p role="alert">{error}</p>}
        <div className="op-actions">
          <button className="op-primary">{t("Save", "احفظ")}</button>
          {existing && (
            <button
              type="button"
              className="text-action danger"
              onClick={() => {
                if (confirm) {
                  if (!canRemove()) return;
                  update({ history: others });
                  close();
                } else setConfirm(true);
              }}
            >
              {confirm ? t("Confirm removal", "أكّد المسح") : t("Remove session", "امسح الجلسة")}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function History({ screen, entries, portions }: {
  screen: Screen;
  entries?: Entry[];
  portions?: Map<string, Interval[]>;
}) {
  const { data, t, now, locale } = screen;
  const [edit, setEdit] = useState<Entry | null>(null);
  const list = entries ?? data.history;
  return (
    <section className="op-panel focus-sessions">
      <div className="op-row justify-between">
        <h2>{t("Focus history", "سجل التركيز")}</h2>
        <button
          className="text-action"
          onClick={() =>
            setEdit({
              id: crypto.randomUUID(),
              mode: "manual",
              day: localDay(now),
              finished: now,
              intervals: [{ from: now - 15 * minute, to: now, taskId: null }],
            })
          }
        >
          <Plus size={17} />
          {t("Log time", "سجّل وقت")}
        </button>
      </div>
      {portions && list.length > 0 && <p className="meta">
        {t("Only matching time is shown. Open a session to edit the full record.",
          "بنعرض الوقت المطابق بس. افتح الجلسة علشان تعدّل السجل كله.")}
      </p>}
      {!list.length && (
        <p className="subtle py-3">{t("No focus sessions yet.", "لسه مفيش جلسات تركيز.")}</p>
      )}
      {list.map((entry) => {
        const displayed = portions?.get(entry.id) ?? entry.intervals;
        const through = displayed.at(-1)?.to ?? entry.finished;
        const tasks = [...new Set(displayed.map((i) => i.taskId))]
          .map((id) => data.tasks.find((task) => task.id === id))
          .filter((item) => !!item);
        const label = tasks.map((task) => nameOf(task, locale)).join(" · ") || t("Open focus", "تركيز حر");
        const categories = [...new Set(displayed.map((i) => i.categoryId))]
          .map((id) => categoryLabel(t, data.categories?.find((c) => c.id === id)));
        return (
          <div className="list-line" key={entry.id}>
            <button className="item-copy item-link" onClick={() => setEdit(entry)}>
              {label}
              <small className="meta">
                {portions ? localDay(through - 1) : entry.day} · {timeOf(through, locale)} {entry.activity}{" "}
                {entry.rating ? " · " + entry.rating + "/5" : ""}
              </small>
              <small className="meta">{categories.join(" · ")}</small>
              {entry.note && <span className="meta">{entry.note}</span>}
            </button>
            <bdi dir="ltr">{digits(totalTime(displayed))}</bdi>
          </div>
        );
      })}
      {edit && <EntryForm screen={screen} entry={edit} close={() => setEdit(null)} />}
    </section>
  );
}
