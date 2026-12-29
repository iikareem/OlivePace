import { equivalent } from "../workspace/changes";
import { currentTime } from "../sync/clock-source";
import { useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Play, Plus, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { localDay, nameOf, newTask, shiftDay, timeOf, type Block, type Screen } from "../workspace/model";
import { startFocus } from "../focus/actions";
import { weekFor } from "../progress/progress";
import { blocksOn } from "./planning";
import { TaskList } from "./tasks";
import { assignCategory } from "./categories";
import { CategoryOptions } from "./category-controls";

function dateInput(ms: number) {
  const d = new Date(ms);
  return localDay(ms) + "T" + [d.getHours(), d.getMinutes()].map((i) => String(i).padStart(2, "0")).join(":");
}

export function Capture({ screen }: { screen: Screen }) {
  const { data, t, update, now } = screen;
  const [removing, setRemoving] = useState<string>();
  const idea = data.inbox.find(item => item.id === removing);
  return (
    <section className="op-panel">
      <h2>{t("Quick capture", "فكرة سريعة")}</h2>
      <form
        className="op-row quick-add mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          const title = String(new FormData(e.currentTarget).get("idea")).trim();
          if (!title) return;
          update({ inbox: [{ id: crypto.randomUUID(), title }, ...data.inbox] });
          e.currentTarget.reset();
        }}
      >
        <input
          name="idea"
          maxLength={180}
          required
          aria-label={t("Thought", "فكرة")}
          placeholder={t("Save a thought for later", "اكتب فكرة ترجع لها بعدين")}
        />
        <button className="op-primary" aria-label={t("Capture", "احفظ الفكرة")}>
          <Plus size={18} />
        </button>
      </form>
      {data.inbox.map((item) => (
        <form
          key={item.id}
          className="capture-item"
          onSubmit={(e) => {
            e.preventDefault();
            const id = new FormData(e.currentTarget).get("captureCategory");
            const category = data.categories?.find((c) => c.id === id && c.status === "active");
            update({
              tasks: [{ ...newTask(item.title, localDay(now)), ...assignCategory(category) }, ...data.tasks],
              inbox: data.inbox.filter((i) => i.id !== item.id),
            });
          }}
        >
          <div className="item-copy">{item.title}</div>
          <div className="op-actions">
            <select
              className="op-input"
              name="captureCategory"
              aria-label={t("Category for ", "تصنيف ") + item.title}
            >
              <CategoryOptions screen={screen} />
            </select>
            <button className="text-action">{t("Make task", "حوّل لمهمة")}</button>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Remove idea", "امسح الفكرة")}
              onClick={() => setRemoving(item.id)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        </form>
      ))}
      {idea && (
        <Dialog title={t("Remove idea", "امسح الفكرة")} close={() => setRemoving(undefined)} closeLabel={t("Close", "اقفل")}>
          <p className="my-4"><bdi>{idea.title}</bdi></p>
          <div className="op-actions">
            <button className="op-secondary danger" onClick={() => {
              update({ inbox: data.inbox.filter(item => item.id !== idea.id) });
              setRemoving(undefined);
            }}>
              {t("Confirm removal", "أكّد المسح")}
            </button>
            <button className="text-action" onClick={() => setRemoving(undefined)}>
              {t("Cancel", "إلغاء")}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function Agenda({ screen }: { screen: Screen }) {
  const { t, now, locale, data, update, go } = screen;
  const [day, setDay] = useState(localDay(now));
  const [edit, setEdit] = useState<Block | null>(null);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const stale =
    !!edit?.title &&
    !equivalent(
      edit,
      data.blocks.find((i) => i.id === edit.id),
    );
  const close = () => {
    setEdit(null);
    setError(false);
    setConfirm(false);
  };
  const blocks = blocksOn(data.blocks, day);
  const archived = new Set(data.tasks.filter(task => task.archived).map(task => task.id));
  const time = (ms: number) => (day !== localDay(ms) ? localDay(ms) + " " : "") + timeOf(ms, locale);
  return (
    <section className="op-panel">
      <div className="op-row justify-between">
        <h2>{t("Calendar", "التقويم")}</h2>
        <button
          className="text-action"
          onClick={() => {
            const from = +new Date(day + "T09:00");
            setEdit({ id: crypto.randomUUID(), title: "", from, to: from + 3_600_000 });
          }}
        >
          <CalendarPlus size={17} />
          {t("Add block", "ضيف فترة")}
        </button>
      </div>
      <div className="op-row mt-3">
        <button
          className="icon-button"
          aria-label={t("Previous day", "اليوم اللي فات")}
          onClick={() => setDay(shiftDay(day, -1))}
        >
          <ChevronLeft className="rtl:rotate-180" />
        </button>
        <input
          className="op-input"
          type="date"
          min="1900-01-01"
          max="9998-12-31"
          aria-label={t("Calendar date", "تاريخ التقويم")}
          value={day}
          onChange={(e) => {
            if (e.target.value) setDay(e.target.value);
          }}
        />
        <button
          className="icon-button"
          aria-label={t("Next day", "اليوم الجاي")}
          onClick={() => setDay(shiftDay(day, 1))}
        >
          <ChevronRight className="rtl:rotate-180" />
        </button>
      </div>
      <div className="week-strip">
        {weekFor(day, locale).map((d) => {
          const date = new Date(d + "T12:00");
          return (
            <button key={d} aria-pressed={d === day} onClick={() => setDay(d)}>
              <small>{date.toLocaleDateString(locale, { weekday: "narrow" })}</small>
              {date.toLocaleDateString(locale, { day: "numeric" })}
              {blocksOn(data.blocks, d).length > 0 && <i />}
            </button>
          );
        })}
      </div>
      {blocks.length === 0 && (
        <p className="subtle my-4">{t("No blocks scheduled.", "مفيش فترات متحددة.")}</p>
      )}
      {blocks.map((b) => (
        <div className="list-line" key={b.id}>
          <button className="item-copy item-link" onClick={() => setEdit(b)}>
            <bdi className="meta">
              {time(b.from)} – {time(b.to)}
            </bdi>
            {b.title}
            {b.taskId && archived.has(b.taskId) && (
              <small className="meta">
                {t("Restore this task or edit the block to focus.", "رجّع المهمة أو عدّل الفترة عشان تبدأ التركيز.")}
              </small>
            )}
          </button>
          <button
            className="icon-button"
            aria-label={t("Start focus", "ابدأ التركيز")}
            disabled={!!b.taskId && archived.has(b.taskId)}
            onClick={() => {
              update(startFocus(data, b.taskId ?? null, currentTime()));
              go("focus");
            }}
          >
            <Play size={16} />
          </button>
        </div>
      ))}
      {data.tasks
        .filter((task) => task.date === day && !task.done && !task.archived)
        .map((task) => (
          <div className="list-line" key={task.id}>
            <div className="item-copy">
              {nameOf(task, locale)}
              {task.category && <small className="meta">{task.category}</small>}
            </div>
            <span className="meta">
              {t("Due", "ميعاد")} {task.dueTime}
            </span>
          </div>
        ))}
      {edit && (
        <Dialog title={t("Time block", "فترة في التقويم")} close={close} closeLabel={t("Close", "اقفل")}>
          <form
            className="op-form"
            onChange={() => setConfirm(false)}
            onSubmit={(e) => {
              e.preventDefault();
              if (stale) return;
              const form = new FormData(e.currentTarget);
              const from = +new Date(String(form.get("from")));
              const to = +new Date(String(form.get("to")));
              const taskId = String(form.get("task"));
              const task = data.tasks.find((task) => task.id === taskId);
              const title = String(form.get("title")).trim() || (task ? nameOf(task, locale) : "");
              if (from < 0 || !(to > from) || !title) return setError(true);
              update({
                blocks: [
                  ...data.blocks.filter((i) => i.id !== edit.id),
                  { ...edit, title, taskId: taskId || undefined, from, to },
                ],
              });
              setDay(localDay(from));
              close();
            }}
          >
            <label>
              {t("Block name", "اسم الفترة")}
              <input name="title" maxLength={180} defaultValue={edit.title} />
            </label>
            <label>
              {t("Task", "المهمة")}
              <select name="task" defaultValue={edit.taskId ?? ""}>
                <option value="">{t("None", "مفيش")}</option>
                {data.tasks
                  .filter((task) => !task.archived || task.id === edit.taskId)
                  .map((task) => (
                    <option key={task.id} value={task.id}>
                      {nameOf(task, locale)}
                      {task.category && " · " + task.category}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {t("Starts", "البداية")}
              <input
                type="datetime-local"
                required
                name="from"
                min={dateInput(0)}
                max="9998-12-31T23:59"
                defaultValue={dateInput(edit.from)}
              />
            </label>
            <label>
              {t("Ends", "النهاية")}
              <input
                type="datetime-local"
                required
                name="to"
                min={dateInput(0)}
                max="9998-12-31T23:59"
                defaultValue={dateInput(edit.to)}
              />
            </label>
            {stale && (
              <p role="alert">
                {t(
                  "This block changed on another device. Reopen it to review.",
                  "الفترة اتغيّرت على جهاز تاني. افتحها تاني للمراجعة.",
                )}
              </p>
            )}
            {error && (
              <p role="alert">
                {t(
                  "Give the block a name or task and choose a later end.",
                  "سمّي الفترة أو اختار مهمة وحدد نهاية بعد البداية.",
                )}
              </p>
            )}
            <div className="op-actions">
              <button className="op-primary" disabled={stale}>
                {t("Save block", "احفظ الفترة")}
              </button>
              {data.blocks.some((i) => i.id === edit.id) && (
                <button
                  type="button"
                  className="text-action danger"
                  disabled={stale}
                  onClick={() => {
                    if (!confirm) return setConfirm(true);
                    update({ blocks: data.blocks.filter((i) => i.id !== edit.id) });
                    close();
                  }}
                >
                  {confirm ? t("Confirm removal", "أكّد المسح") : t("Remove", "امسح")}
                </button>
              )}
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}

export function Plan({ screen }: { screen: Screen }) {
  return (
    <div className="today-grid plan-grid">
      <div className="op-stack">
        <TaskList screen={screen} />
      </div>
      <div className="op-stack">
        <Agenda screen={screen} />
        <Capture screen={screen} />
      </div>
    </div>
  );
}
