import { useState } from "react";
import { Archive, CalendarDays, Leaf, Minus, Plus } from "lucide-react";
import { Editor, Segments } from "../planning/editor";
import { currentTime } from "../sync/clock-source";
import { localDay, nameOf, type Habit, type HabitSchedule, type Screen } from "../workspace/model";
import { useDraft } from "../workspace/use-draft";
import { changeSchedule, habitPeriod, targetLimit, weekFor } from "./progress";
import { LinkPicker, useLinks } from "./links";

type Period = NonNullable<HabitSchedule["period"]>;

export function HabitForm({ screen, item, close }: { screen: Screen; item: Habit; close: () => void }) {
  const { data, update, locale, t } = screen;
  const { existing, merge, canRemove, conflict } = useDraft(item, data.habits, t);
  const [confirm, setConfirm] = useState(false);
  const [period, setPeriod] = useState<Period>(item.period ?? "week");
  const [days, setDays] = useState(item.days);
  const [target, setTarget] = useState(String(item.target));
  const [every, setEvery] = useState(String(item.every ?? 10));
  const links = useLinks(screen, item, "habits");
  const weekLocale = data.weekLocale ?? locale;
  const today = localDay(screen.now);
  const label = period === "month" ? t("Days per month", "أيام في الشهر") :
    period === "week" ? t("Days per week", "أيام في الأسبوع") : t("Target days", "الأيام المطلوبة");
  const limit = targetLimit(period, days, +every);
  const rule = { period, days, target: +target, every: period === "custom" ? +every : undefined };
  const valid = !!days.length && Number.isInteger(+target) && +target > 0 && +target <= limit &&
    (period !== "custom" || (Number.isInteger(+every) && +every > 0 && +every <= 3650));
  const sample = valid ? habitPeriod(changeSchedule(item, rule, today), today, weekLocale) : null;
  const setSchedule = (type: Period, selected: number[]) => {
    setConfirm(false);
    setPeriod(type);
    setDays(selected);
    const max = targetLimit(type, selected, +every);
    if (max && +target > max) setTarget(String(max));
  };
  const check = () => {
    if (!confirm) return setConfirm(true);
    if (!canRemove()) return;
    update({ habits: data.habits.map(h => h.id === item.id ? { ...h, archived: true } : h) });
    close();
  };
  return (
    <Editor t={t} icon={Leaf} title={existing ? t("Edit habit", "عدّل العادة") : t("Add habit", "ضيف عادة")}
      close={close} submit={t("Save habit", "احفظ العادة")} disabled={!valid || links.stale}
      actions={existing && (
        <button type="button" className="text-action danger" onClick={check}>
          <Archive size={16} />{confirm ? t("Confirm archive", "أكّد الأرشفة") : t("Archive", "أرشفة")}
        </button>
      )}
      onChange={() => setConfirm(false)}
      onSubmit={e => {
        e.preventDefault();
        const title = String(new FormData(e.currentTarget).get("title")).trim();
        if (!title || !valid || links.stale) return;
        const day = localDay(currentTime());
        const habit = merge({
          ...changeSchedule(existing ? item : { ...item, since: day }, rule, day),
          ...(title !== nameOf(item, locale) ? { title, ar: undefined } : {}),
          categoryIds: links.categoryIds,
        }, ["days", "period", "target", "every", "previous", "since"]);
        if (!habit) return;
        update({
          habits: existing ? data.habits.map(h => h.id === item.id ? habit : h) : [...data.habits, habit],
          tasks: links.taskLinks(),
        });
        close();
      }}>
      <label>
        {t("Habit name", "اسم العادة")}
        <input type="text" name="title" maxLength={120} dir="auto" required pattern=".*\S.*"
          placeholder={t("Read for 20 minutes", "اقرأ لمدة ٢٠ دقيقة")} defaultValue={nameOf(item, locale)} />
      </label>
      <fieldset>
        <legend>{t("Repeat", "التكرار")}</legend>
        <Segments label={t("Repeat", "التكرار")} value={period}
          options={[["week", t("Weekly", "أسبوعي")], ["month", t("Monthly", "شهري")], ["custom", t("Custom", "مخصص")]]}
          change={v => setSchedule(v as Period, days)} />
      </fieldset>
      {period === "custom" && (
        <label className="count-row">
          <span>{t("Repeat every (days)", "التكرار كل كام يوم")}</span>
          <input type="number" inputMode="numeric" name="every" min={1} max={3650} required
            value={every} onChange={e => setEvery(e.target.value)} />
        </label>
      )}
      <div className="count-row">
        <label htmlFor="habit-target">{label}</label>
        <div className="number-stepper">
          <button type="button" aria-label={t("Decrease target", "قلّل الهدف")} disabled={+target <= 1}
            onClick={() => { setTarget(String(+target - 1)); setConfirm(false); }}><Minus size={16} /></button>
          <input id="habit-target" type="number" inputMode="numeric" name="target" min={1} max={limit || 1} required
            value={target} onChange={e => setTarget(e.target.value)} />
          <button type="button" aria-label={t("Increase target", "زوّد الهدف")} disabled={+target >= limit}
            onClick={() => { setTarget(String(+target + 1)); setConfirm(false); }}><Plus size={16} /></button>
        </div>
      </div>
      <fieldset className="day-controls">
        <div className="op-row justify-between">
          <span className="field-label">{t("Scheduled days", "الأيام المحددة")}</span>
          <button className="text-action" type="button" aria-pressed={days.length === 7}
            onClick={() => setSchedule(period, [0,1,2,3,4,5,6])}>{t("Any day", "أي يوم")}</button>
        </div>
        <div className="weekday-pills" role="group" aria-label={t("Scheduled days", "الأيام المحددة")}>
          {weekFor(today, weekLocale).map(date => {
            const d = new Date(date + "T12:00");
            const index = d.getDay();
            const selected = days.includes(index);
            return (
              <button key={index} type="button" aria-pressed={selected} title={d.toLocaleDateString(locale, { weekday: "long" })}
                onClick={() => setSchedule(period, selected ? days.filter(i => i !== index) : [...days, index].sort())}>
                {d.toLocaleDateString(locale, { weekday: "short" })}
              </button>
            );
          })}
        </div>
      </fieldset>
      {!valid && <p role="alert">{!days.length ? t("Choose at least one day.", "اختار يوم واحد على الأقل.") :
        period === "custom" && (!Number.isInteger(+every) || +every < 1 || +every > 3650) ?
          t("Choose between 1 and 3,650 days.", "اختار من يوم لـ ٣٦٥٠ يوم.") :
          t("Choose a target from 1 to ", "اختار هدف من ١ لـ ") + limit.toLocaleString(locale)}</p>}
      {sample && sample.target < +target && (
        <p className="editor-hint"><CalendarDays size={16} />
          {t("Available days this period", "الأيام المتاحة الفترة دي")} · {sample.target.toLocaleString(locale)}
        </p>
      )}
      {existing && valid && changeSchedule(item, rule, today) !== item &&
        <small>{t("Changes start today. Earlier results stay the same.", "التعديل من النهارده. النتايج القديمة هتفضل زي ما هي.")}</small>}
      <LinkPicker screen={screen} links={links} kind="habits" />
      {conflict}
      {confirm && <p className="editor-hint" role="status">
        {t("Archiving pauses new check-ins. History and links stay available when you restore the habit.",
          "الأرشفة هتوقّف التسجيلات الجديدة. السجل والروابط هيفضلوا موجودين لما ترجّع العادة.")}
      </p>}
    </Editor>
  );
}
