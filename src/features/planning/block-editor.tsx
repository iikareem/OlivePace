import { useState } from "react";
import { CalendarClock, Clock3, Trash2 } from "lucide-react";
import { Picker } from "@/components/ui/picker";
import { equivalent } from "../workspace/changes";
import { localDay, nameOf, timeOf, type Block, type Screen } from "../workspace/model";
import { minute } from "../focus/clock";
import { Editor, Segments } from "./editor";
import { taskChoices } from "./choices";

function dateInput(ms: number) {
  const d = new Date(ms);
  return localDay(ms) + "T" + [d.getHours(), d.getMinutes()].map(i => String(i).padStart(2, "0")).join(":");
}

const lengths = [15, 30, 45, 60];
const last = "9998-12-31T23:59";

export function BlockEditor({ screen, item, close, onSaved }: {
  screen: Screen;
  item: Block;
  close: () => void;
  onSaved: (day: string) => void;
}) {
  const { data, t, locale, update } = screen;
  const [name, setName] = useState(item.title);
  const [taskId, setTaskId] = useState(item.taskId ?? "");
  const [start, setStart] = useState(dateInput(item.from));
  const [end, setEnd] = useState(dateInput(item.to));
  const initialMinutes = (item.to - item.from) / minute;
  const [preset, setPreset] = useState(lengths.includes(initialMinutes) ? String(initialMinutes) : "");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const existing = !!item.title;
  const stale = existing && !equivalent(item, data.blocks.find(b => b.id === item.id));
  const from = +new Date(start);
  const to = preset ? from + Number(preset) * minute : +new Date(end);
  const duration = (to - from) / minute;
  const task = data.tasks.find(task => task.id === taskId);
  const title = name.trim() || (task ? nameOf(task, locale) : "");
  const valid = from >= 0 && to > from && to <= +new Date(last);
  const reset = () => { setConfirm(false); setError(false); };
  const dateLabel = valid && localDay(from) !== localDay(to)
    ? new Date(to).toLocaleDateString(locale, { day: "numeric", month: "short" }) + " " : "";
  const label = t("Duration", "المدة");
  return (
    <Editor t={t} title={t("Time block", "فترة في التقويم")} icon={CalendarClock} close={close}
      submit={t("Save block", "احفظ الفترة")} disabled={stale} onChange={reset}
      onSubmit={e => {
        e.preventDefault();
        if (stale) return;
        if (!valid || !title || (taskId && (!task || (task.archived && item.taskId !== taskId)))) {
          setError(true);
          return;
        }
        update({ blocks: [...data.blocks.filter(b => b.id !== item.id),
          { ...item, title, from, to, taskId: taskId || undefined }] });
        onSaved(localDay(from));
        close();
      }}
      actions={existing && (
        <button type="button" className="text-action danger" disabled={stale} onClick={() => {
          if (!confirm) return setConfirm(true);
          update({ blocks: data.blocks.filter(b => b.id !== item.id) });
          close();
        }}>
          <Trash2 size={16} />{confirm ? t("Confirm removal", "أكّد المسح") : t("Remove", "امسح")}
        </button>
      )}>
      <label>
        {t("Block name", "اسم الفترة")}
        <input name="title" maxLength={180} dir="auto" value={name} onChange={e => setName(e.target.value)}
          placeholder={task ? nameOf(task, locale) : t("Name this block or choose a task", "سمّي الفترة أو اختار مهمة")} />
      </label>
      <Picker t={t} showLabel name="task" label={t("Task", "المهمة")} value={taskId}
        choices={taskChoices(screen, data.tasks.filter(task => !task.archived || task.id === item.taskId),
          t("No linked task", "من غير مهمة"))}
        choose={id => { setTaskId(id); reset(); }} />
      <label>
        {t("Starts", "البداية")}
        <input type="datetime-local" required name="from" min={dateInput(0)} max={last}
          value={start} onChange={e => setStart(e.target.value)} />
      </label>
      <fieldset>
        <legend>{label}</legend>
        <Segments label={label} value={preset} options={[
          ...lengths.map(n => [String(n), n + t(" min", " د")] as [string, string]),
          ["", t("Custom", "مخصص")],
        ]} change={next => {
          if (!next && preset && valid) setEnd(dateInput(to));
          setPreset(next);
          reset();
        }} />
      </fieldset>
      {!preset && (
        <label>
          {t("Ends", "النهاية")}
          <input type="datetime-local" name="to" required min={dateInput(0)} max={last}
            value={end} onChange={e => setEnd(e.target.value)} />
        </label>
      )}
      {valid && (
        <div className="duration-preview" role="status">
          <Clock3 size={17} /><span>{duration.toLocaleString(locale)} {t("min", "دقيقة")} · {t("Ends at", "هتخلص")}{" "}
            <bdi>{dateLabel}{timeOf(to, locale)}</bdi></span>
        </div>
      )}
      {stale && <p role="alert">{t("This block changed on another device. Reopen it to review.",
        "الفترة اتغيّرت على جهاز تاني. افتحها تاني للمراجعة.")}</p>}
      {error && <p role="alert">{!valid ? t("Choose an end after the start.", "اختار نهاية بعد البداية.") :
        t("Enter a name or select an available task.", "سمّي الفترة أو اختار مهمة متاحة.")}</p>}
    </Editor>
  );
}
