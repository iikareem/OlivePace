import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useHabitDraft } from "@/features/progress/use-habit-draft";
import type { Habit } from "@/features/workspace/model";
import { FormRow } from "../parts/form-row";
import type { MacScreen } from "../shell";
import { DayChips } from "../smart/chips";
import { TargetChoice, TasksChoice } from "../smart/choices";
import { problemText } from "../smart/use-entry";
import { Sheet } from "./sheet";
import { TitleField } from "./title-field";

export function HabitSheet({ screen, item, close, saved }: { screen: MacScreen; item: Habit; close: () => void; saved: () => void }) {
  const { data, t, locale, now } = screen;
  const { draft, set, error, existing, conflict, limit, save, archive } = useHabitDraft(screen, item);
  const [confirm, setConfirm] = useState(false);
  const weekly = !item.period || item.period === "week";
  const change = (next: Partial<typeof draft>) => { set(next); setConfirm(false); };
  return (
    <Sheet
      label={existing ? t("Edit habit", "عدّل العادة") : t("Add a habit", "ضيف عادة")}
      title={<TitleField label={t("Habit name", "اسم العادة")} most={120} value={draft.title} onChange={(title) => change({ title })} />}
      close={close}
      footer={(
        <>
          {existing && !item.archived ? (
            <button type="button" className={`btn${confirm ? " danger" : ""}`} onClick={() => {
              if (!confirm) return setConfirm(true);
              const patch = archive();
              if (!patch) return;
              screen.commit(patch, t("Habit archived", "العادة اتأرشفت"));
              close();
            }}>{confirm ? t("Confirm archive", "أكّد الأرشفة") : t("Archive", "أرشفة") + "…"}</button>
          ) : null}
          <span className="sp" />
          <button type="button" className="btn" onClick={close}>{t("Cancel", "إلغاء")}</button>
          <button type="button" className="btn p" data-sheet-submit onClick={() => {
            const patch = save();
            if (!patch) return;
            if (existing) screen.update(patch);
            else screen.commit(patch, `${t("Added", "اتضافت")}: ${draft.title.trim()}`);
            saved();
          }}>{t("Save", "احفظ")}</button>
        </>
      )}
    >
      <div className="form-body">
        <FormRow label={weekly ? t("Weekly target", "الهدف الأسبوعي") : t("Target", "الهدف")}>
          <TargetChoice locale={locale} rule={item} limit={weekly ? 7 : limit} align="end" value={draft.target} onChange={(target) => change({ target })} />
        </FormRow>
        <FormRow label={t("Scheduled days", "الأيام المحددة")}>
          <DayChips days={draft.days} locale={locale} weekLocale={data.weekLocale ?? locale} now={now} onChange={(days) => change({ days })} />
        </FormRow>
        <FormRow label={t("Linked tasks", "المهام المرتبطة")}>
          <TasksChoice locale={locale} align="end" data={data} values={draft.links} onChange={(links) => change({ links })} />
        </FormRow>
      </div>
      {confirm && !conflict ? (
        <div className="note" role="status">
          {t("This pauses new check-ins. Your history and task links stay available when you restore the habit.",
            "هنوقّف التسجيلات الجديدة. السجل والمهام المرتبطة هيفضلوا موجودين لما ترجّع العادة.")}
        </div>
      ) : null}
      {conflict || error ? (
        <div className="note w" role={conflict ? undefined : "alert"}><TriangleAlert className="i" />{conflict || problemText("days", locale)}</div>
      ) : null}
    </Sheet>
  );
}
