import { useDraft } from "../workspace/use-draft";
import { currentTime } from "../sync/clock-source";
import { useState } from "react";
import { Archive, CalendarCheck, CalendarDays, Flag, Link2, ListChecks, ListPlus, Palette, Pin, Plus, SlidersHorizontal } from "lucide-react";
import { ChoiceList, Picker } from "@/components/ui/picker";
import { Editor, ExtraFields, Segments } from "./editor";
import { taskChoices } from "./choices";
import { minute, totalTime } from "../focus/clock";
import {
  allIntervals,
  localDay,
  nameOf,
  newTask,
  shiftDay,
  type Category,
  type Screen,
  type Task,
} from "../workspace/model";
import { forToday, pinForToday, recurring } from "./planning";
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
import { CategoryMark, CategoryStyle, categoryChoices, fallbackLabel } from "./category-controls";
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
  const today = localDay(now);
  const tomorrow = shiftDay(today, 1);
  const [date, setDate] = useState(task.date);
  const [customDate, setCustomDate] = useState(!!date && date !== today && date !== tomorrow);
  const [priority, setPriority] = useState(String(task.priority));
  const [parent, setParent] = useState(task.parent ?? "");
  const setDue = (value: string) => { setDate(value); setCustomDate(false); };
  const chooseCategory = (value: string) => {
    setLabel(isFallback(value) ? "" : value);
    setUnavailable(false);
  };
  const categoryOptions = categoryChoices(screen, categories);
  categoryOptions.unshift({ id: "", label: fallbackLabel(t), icon: <CategoryMark /> });
  if (label && !match) categoryOptions.push({ id: ":draft", label, icon: <Plus size={17} /> });
  const groups = [
    ["habit", data.habits.filter(h => !h.archived), t("Linked habits", "العادات المرتبطة"), task.habits],
    ["goal", data.goals, t("Linked goals", "الأهداف المرتبطة"), task.goals],
  ] as const;
  const [linkCount, setLinkCount] = useState((task.habits?.length ?? 0) + (task.goals?.length ?? 0));
  const [dueTime, setDueTime] = useState(task.dueTime ?? "");
  const [minutes, setMinutes] = useState(String(task.minutes || ""));
  const repeatLabel = repeat === "daily" ? t("Daily", "كل يوم") : repeat ? t("Weekly", "كل أسبوع") : "";
  const actual = Math.floor(totalTime(allIntervals(data, now).filter((i) => i.taskId === task.id)) / minute);
  const archive = () => {
    if (!confirm) return setConfirm(true);
    if (!canRemove()) return;
    update(taskState(data, task.id, "archive"));
    close();
  };
  return (
    <Editor t={t} icon={ListChecks} close={close}
      title={existing ? t("Edit task", "عدّل المهمة") : t("Add task", "ضيف مهمة")}
      submit={t("Save task", "احفظ المهمة")}
      onChange={() => setConfirm(false)}
      actions={existing && (
        <button type="button" className="text-action danger" onClick={archive}>
          <Archive size={16} />{confirm ? t("Confirm archive", "أكّد الأرشفة") : t("Archive", "أرشفة")}
        </button>
      )}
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
        <input name="title" dir="auto" required pattern=".*\S.*" maxLength={180} defaultValue={nameOf(task, locale)}
          placeholder={t("What needs doing?", "عايز تعمل إيه؟")} />
      </label>
      <fieldset>
        <legend>{t("Due date", "التاريخ")}</legend>
        <div className="field-stack">
          <div className="quick-dates">
            <button type="button" aria-pressed={!customDate && date === today} onClick={() => setDue(today)}>
              <CalendarCheck size={16} />{t("Today", "النهارده")}
            </button>
            <button type="button" aria-pressed={!customDate && date === tomorrow} onClick={() => setDue(tomorrow)}>
              {t("Tomorrow", "بكرة")}
            </button>
            <button type="button" aria-pressed={customDate} onClick={() => setCustomDate(true)}>
              <CalendarDays size={16} />{t("Pick date", "اختار تاريخ")}
            </button>
            <button type="button" aria-pressed={!customDate && !date} disabled={!!repeat} onClick={() => setDue("")}>
              {t("No date", "من غير تاريخ")}
            </button>
          </div>
          <input name="date" aria-label={t("Due date", "التاريخ")} type={customDate ? "date" : "hidden"}
            min="1900-01-01" max="9998-12-31" value={date} required={!!repeat}
            onChange={e => setDate(e.target.value)} />
        </div>
      </fieldset>
      <div className="field-stack">
        <Picker name="category" showLabel label={t("Category", "التصنيف")} t={t}
          choices={categoryOptions} value={match?.id ?? (label ? ":draft" : "")}
          choose={id => { if (id !== ":draft") chooseCategory(categories.find(c => c.id === id)?.name ?? ""); }}
          create={chooseCategory} />
        {unavailable && (
          <p role="alert">{t("This category changed or is archived. Pick another or restore it in Plan.",
            "التصنيف اتغيّر أو اتأرشف. اختار غيره أو رجّعه من الخطة.")}</p>
        )}
        {!isFallback(label) && !match && !unavailable && (
          <ExtraFields label={t("New category · color and icon", "تصنيف جديد · اللون والأيقونة")} icon={Palette}>
            <CategoryStyle t={t} draft={style} change={change => setStyle({ ...style, ...change })} />
          </ExtraFields>
        )}
      </div>
      <fieldset>
        <legend>{t("Priority", "الأولوية")}</legend>
        <Segments name="priority" label={t("Priority", "الأولوية")} value={priority} change={setPriority}
          options={[["0", t("Low", "قليلة")], ["1", t("Medium", "متوسطة")],
            ["2", <span className="editor-row" key="high"><Flag size={15} />{t("High", "عالية")}</span>]]} />
      </fieldset>
      <ExtraFields label={t("Task details", "تفاصيل المهمة")} className="task-details" icon={SlidersHorizontal}
        summary={[dueTime, minutes ? minutes + t(" min", " د") : "", repeatLabel].filter(Boolean).join(" · ")}>
        <div className="form-grid">
          <label>{t("Due time", "الوقت")}<input name="time" type="time" value={dueTime} onChange={e => setDueTime(e.target.value)} /></label>
          <label>
            {t("Estimate (min)", "المتوقع بالدقيقة")}
            <input name="minutes" type="number" min={0} max={100000} value={minutes}
              onChange={e => setMinutes(e.target.value)} placeholder="0" />
          </label>
        </div>
        {!task.template && (
          <fieldset>
            <legend>{t("Repeat", "التكرار")}</legend>
            <Segments name="repeat" label={t("Repeat", "التكرار")} value={repeat} options={[
              ["", t("Never", "من غير تكرار")], ["daily", t("Daily", "كل يوم")], ["weekly", t("Weekly", "كل أسبوع")],
            ]} change={option => {
              setRepeat(option);
              if (option && !date) setDue(today);
            }} />
          </fieldset>
        )}
        {parents.length > 0 && (
          <Picker t={t} label={t("Parent task", "المهمة الأساسية")} showLabel name="parent"
            choices={taskChoices(screen, parents, t("None", "مفيش"))} value={parent} choose={setParent} />
        )}
        <label className="inline-check">
          <input type="checkbox" name="queue" defaultChecked={task.queued} />
          {t("Add to focus queue", "ضيف لطابور التركيز")}
        </label>
      </ExtraFields>
      {groups.some(([, items]) => items.length) && (
        <ExtraFields className="task-links" label={t("Habits and goals", "العادات والأهداف")} icon={Link2}
          summary={linkCount ? String(linkCount) : undefined}>
          {groups.map(([key, items, title, linked]) => !!items.length && (
            <fieldset key={key}>
              <legend>{title}</legend>
              {items.map(item => (
                <label className="inline-check" key={item.id}>
                  <input name={key} type="checkbox" value={item.id} defaultChecked={linked?.includes(item.id)}
                    onChange={e => setLinkCount(linkCount + (e.target.checked ? 1 : -1))} />
                  <bdi>{nameOf(item, locale)}</bdi>
                  {match && item.categoryIds?.includes(match.id) &&
                    <small>{t("Via category", "من التصنيف")}</small>}
                </label>
              ))}
            </fieldset>
          ))}
        </ExtraFields>
      )}
      {existing && <p className="subtle">{t("Focused so far", "وقت التركيز")} · {actual} {t("min", "د")}</p>}
      {conflict}
    </Editor>
  );
}

function PinTasks({ screen, close }: { screen: Screen; close: () => void }) {
  const { data, t, now, update } = screen;
  const day = localDay(now);
  const [ids, setIds] = useState<string[]>([]);
  const choices = taskChoices(screen, data.tasks.filter(task =>
    !task.archived && !task.done && !forToday(task, day)));
  const selected = choices.filter(c => ids.includes(c.id)).map(c => c.id);
  return (
    <Editor t={t} title={t("Choose tasks for today", "اختار مهام النهارده")} close={close} icon={Pin}
      disabled={!selected.length} submit={t("Pin for today", "ثبّت للنهارده") + (selected.length ? " · " + selected.length : "")}
      onSubmit={e => {
        e.preventDefault();
        update({ tasks: pinForToday(data.tasks, selected, localDay(currentTime())) });
        close();
      }}>
      <p className="subtle">{t("Pins last until midnight. Your deadlines stay the same.",
        "المهام هتفضل متثبّتة لحد نص الليل، ومواعيدها مش هتتغيّر.")}</p>
      <ChoiceList t={t} label={t("Tasks", "المهام")} multiple choices={choices} selected={selected}
        empty={t("No other open tasks to add.", "مفيش مهام مفتوحة تانية تضيفها.")}
        choose={id => setIds(ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id])} />
    </Editor>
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
  const [pinning, setPinning] = useState(false);
  const items = data.tasks.filter(
    (task) =>
      !task.archived &&
      (!queue || (task.queued && !task.done)) &&
      (!today || forToday(task, day)),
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
          <div className="op-row today-heading justify-between">
            <h2>
              {today ? t("Today’s tasks", "مهام النهارده") : t("Focus queue", "طابور التركيز")}{" "}
              {!queue && (
                <small>
                  {items.filter((i) => i.done).length}/{items.length}
                </small>
              )}
            </h2>
            <div className="editor-actions">
              {today && (
                <button className="text-action" onClick={() => setPinning(true)}>
                  <ListPlus size={17} />{t("Choose existing", "اختار من مهامك")}
                </button>
              )}
              <button className="text-action add-task" onClick={() => setEditor({ ...newTask("", day), queued: queue })}>
                <Plus size={17} />{t("Add task", "ضيف مهمة")}
              </button>
            </div>
          </div>
          <TaskRows screen={screen} items={items} times={times} edit={setEditor} today={today} />
        </>
      ) : (
        <TaskBoard screen={screen} times={times} byCategory={byCategory} edit={setEditor} />
      )}
      {pinning && <PinTasks screen={screen} close={() => setPinning(false)} />}
      {editor && <TaskEditor key={editor.id} screen={screen} task={editor} close={() => setEditor(null)} />}
    </section>
  );
}
