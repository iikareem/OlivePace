import { useState } from "react";
import { Target, TriangleAlert } from "lucide-react";
import { useTaskDraft } from "@/features/planning/use-task-draft";
import { localDay, nameOf, type Task } from "@/features/workspace/model";
import { FormRow } from "../parts/form-row";
import { Segmented } from "../parts/segmented";
import { Switch } from "../parts/switch";
import type { MacScreen } from "../shell";
import { CategoryChoice, DateChoice, habitIcons, LengthChoice, LinksChoice, ParentChoice, RepeatChoice, TimeChoice } from "../smart/choices";
import { problemText } from "../smart/use-entry";
import { numerals } from "../text";
import { Sheet } from "./sheet";
import { TitleField } from "./title-field";

export function TaskSheet({ screen, item, idea, close, saved }: { screen: MacScreen; item: Task; idea?: string; close: () => void; saved: () => void }) {
  const { data, t, locale, now } = screen;
  const { fields, set, problem, existing, conflict, category, parents, focused, save, archive } = useTaskDraft(screen, item, idea);
  const [confirm, setConfirm] = useState(false);
  const shared = { locale, align: "end" as const };
  const names = { queue: t("In focus queue", "في طابور التركيز"), priority: t("Priority", "الأولوية") };
  const links = [...data.goals, ...data.habits].filter((link) => fields.links.includes(link.id));
  const [first, ...others] = links;
  const Icon = first && !data.goals.some((goal) => goal.id === first.id)
    ? habitIcons[data.habits.findIndex((habit) => habit.id === first.id) % habitIcons.length]! : Target;
  return (
    <Sheet
      label={existing ? t("Edit task", "عدّل المهمة") : t("Add a task", "ضيف مهمة")}
      title={<TitleField label={t("Task name", "اسم المهمة")} most={180} value={fields.title} onChange={(title) => set({ title })} />}
      close={close}
      footer={(
        <>
          {existing ? (
            <button type="button" className={`btn${confirm ? " danger" : ""}`} onClick={() => {
              if (!confirm) return setConfirm(true);
              const patch = archive();
              if (!patch) return;
              screen.commit(patch, t("Task archived", "المهمة اتأرشفت"));
              close();
            }}>{confirm ? t("Confirm archive", "أكّد الأرشفة") : t("Archive", "أرشفة") + "…"}</button>
          ) : null}
          <span className="sp" />
          <button type="button" className="btn" onClick={close}>{t("Cancel", "إلغاء")}</button>
          <button type="button" className="btn p" data-sheet-submit onClick={() => {
            const patch = save();
            if (!patch) return;
            if (existing) screen.update(patch);
            else screen.commit(patch, `${t("Added", "اتضافت")}: ${fields.title.trim()}`);
            saved();
          }}>{t("Save", "احفظ")}</button>
        </>
      )}
    >
      <div className="form-body">
        <FormRow label={t("Category", "التصنيف")}>
          <CategoryChoice {...shared} data={data} now={now} none value={category?.id ?? (fields.category ? undefined : "")}
            pending={category ? undefined : fields.category || undefined}
            onChange={(id) => set({ category: data.categories?.find((other) => other.id === id)?.name ?? "" })} create={(name) => set({ category: name })} />
        </FormRow>
        <FormRow label={t("Due", "ميعاد")}>
          <DateChoice {...shared} data={data} now={now} value={fields.date}
            onChange={(date, time) => set({ date, dueTime: date ? time ?? fields.dueTime : "" })} />
          {fields.date || fields.dueTime ? (
            <TimeChoice {...shared} label={t("Due time", "الوقت")} now={now} none value={fields.dueTime}
              onChange={(dueTime) => set({ dueTime, date: fields.date || localDay(now) })} />
          ) : null}
        </FormRow>
        <FormRow label={t("Estimate", "المدة")}>
          <LengthChoice {...shared} label={t("Estimate", "المدة")} data={data} title={fields.title} none most={100_000} value={fields.minutes} onChange={(minutes) => set({ minutes })} />
          {focused ? <span className="cap">{numerals(t(`${focused} min focused`, `${focused} د تركيز`), locale)}</span> : null}
        </FormRow>
        <FormRow label={names.priority}>
          <Segmented label={names.priority} value={String(fields.priority)}
            options={[t("Low", "قليلة"), t("Medium", "متوسطة"), t("High", "عالية")].map((label, value) => ({ value: String(value), label }))}
            onChange={(value) => set({ priority: Number(value) })} />
        </FormRow>
        {item.template ? null : (
          <FormRow label={t("Repeat", "التكرار")}>
            <RepeatChoice {...shared} value={fields.repeat ?? null}
              onChange={(repeat) => set({ repeat: repeat ?? undefined, date: fields.date || (repeat ? localDay(now) : "") })} />
          </FormRow>
        )}
        <FormRow label={names.queue}><Switch label={names.queue} on={fields.queued} onChange={(queued) => set({ queued })} /></FormRow>
        {parents.length ? (
          <FormRow label={t("Parent task", "المهمة الأساسية")}>
            <ParentChoice {...shared} tasks={parents} value={fields.parent} onChange={(parent) => set({ parent })} />
          </FormRow>
        ) : null}
        <FormRow label={t("Part of", "جزء من")}>
          <span className="row partof">
            {first ? (
              <span className="cat" title={links.map((link) => nameOf(link, locale)).join("\n")}>
                <Icon className="i" style={{ width: 13, height: 13 }} /><span className="line1" dir="auto">{nameOf(first, locale)}</span>
                {others.length ? <span className="num">+{numerals(others.length, locale)}</span> : null}
              </span>
            ) : null}
            <LinksChoice {...shared} data={data} values={fields.links} onChange={(ids) => set({ links: ids })}
              button={<span className="btn g">{t("Edit links", "عدّل الروابط")}</span>} />
          </span>
        </FormRow>
      </div>
      {conflict || problem ? (
        <div className="note w" role={conflict ? undefined : "alert"}>
          <TriangleAlert className="i" />
          {conflict || (problem === "date" ? t("A task that repeats needs a date.", "المهمة اللي بتتكرر لازم يكون ليها تاريخ.") : problemText(problem!, locale))}
        </div>
      ) : null}
    </Sheet>
  );
}
