import { useState } from "react";
import { Check, TriangleAlert, X } from "lucide-react";
import { useGoalDraft } from "@/features/progress/use-goal-draft";
import { nameOf, type Goal } from "@/features/workspace/model";
import { FormRow } from "../parts/form-row";
import type { MacScreen } from "../shell";
import { DateChoice, TasksChoice } from "../smart/choices";
import { problemText } from "../smart/use-entry";
import { Sheet } from "./sheet";
import { TitleField } from "./title-field";

export function GoalSheet({ screen, item, links, close, saved }: { screen: MacScreen; item: Goal; links?: string[]; close: () => void; saved: () => void }) {
  const { data, t, locale, now } = screen;
  const { draft, set, rename, drop, append, error, existing, conflict, save } = useGoalDraft(screen, item, links);
  const [typed, setTyped] = useState("");
  const add = () => {
    if (!typed.trim()) return;
    append(typed.trim());
    setTyped("");
  };
  return (
    <Sheet
      label={existing ? t("Edit goal", "عدّل الهدف") : t("Add a goal", "ضيف هدف")}
      title={<TitleField label={t("Goal name", "اسم الهدف")} most={140} value={draft.title} onChange={(title) => set({ title })} />}
      close={close}
      footer={(
        <>
          <span className="sp" />
          <button type="button" className="btn" onClick={close}>{t("Cancel", "إلغاء")}</button>
          <button type="button" className="btn p" data-sheet-submit onClick={() => {
            // A milestone still in the field counts too.
            const patch = save(typed);
            if (!patch) return;
            if (existing) screen.update(patch);
            else screen.commit(patch, `${t("Added", "اتضافت")}: ${draft.title.trim()}`);
            saved();
          }}>{t("Save", "احفظ")}</button>
        </>
      )}
    >
      <div className="form-body">
        <FormRow label={t("Target date", "تاريخ الهدف")}>
          <DateChoice locale={locale} align="end" label={t("Target date", "تاريخ الهدف")} data={data} now={now} value={draft.due} onChange={(due) => set({ due })} />
        </FormRow>
        <FormRow label={t("Linked tasks", "المهام المرتبطة")}>
          <TasksChoice locale={locale} align="end" data={data} values={draft.links} onChange={(next) => set({ links: next })} />
        </FormRow>
        <div className="fr stack">
          <span className="sub">{t("Milestones", "المراحل")}</span>
          <div className="many steps">
            {draft.milestones.map((step) => (
              <div key={step.id} className="li">
                <span className={`ck${step.done ? " on" : ""}`}>{step.done ? <Check className="i" /> : null}</span>
                <input className="t" aria-label={t("Milestone", "مرحلة")} maxLength={120} dir="auto" value={nameOf(step, locale)} onChange={(event) => rename(step.id, event.target.value)} />
                <button type="button" className="ib" aria-label={`${t("Remove milestone", "امسح المرحلة")} · ${nameOf(step, locale)}`} onClick={() => drop(step.id)}><X className="i" /></button>
              </div>
            ))}
            <div className="li add">
              <span className="ck" />
              <input className="t" name="milestone" aria-label={t("Add milestone", "ضيف مرحلة")} placeholder={t("Add milestone", "ضيف مرحلة")} maxLength={120} dir="auto" value={typed}
                onChange={(event) => setTyped(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.metaKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  add();
                }} />
            </div>
          </div>
        </div>
      </div>
      {conflict || error ? (
        <div className="note w" role={conflict ? undefined : "alert"}><TriangleAlert className="i" />{conflict || problemText("name", locale)}</div>
      ) : null}
    </Sheet>
  );
}
