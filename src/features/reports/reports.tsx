import { useFormVersion } from "../workspace/use-draft";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { History } from "../focus/history";
import { digits, minute } from "../focus/clock";
import { habitDone, localDay, nameOf, shiftDay, type Screen } from "../workspace/model";
import { GoalsList } from "../workspace/today";
import { reportPeriod, summarize, type Bucket } from "./metrics";

export function Reports({ screen }: { screen: Screen }) {
  const { data, update, t, locale, now } = screen;
  const [month, setMonth] = useState(false);
  const [day, setDay] = useState(localDay(now));
  const [group, setGroup] = useState<"tasks" | "categories" | "activities">("tasks");
  const [drill, setDrill] = useState<{ label: string; bucket: Bucket } | null>(null);
  const weekLocale = data.weekLocale ?? locale;
  const { first, until, previous, dates, metrics } = useMemo(() => {
    const period = reportPeriod(day, month, weekLocale);
    return { ...period, metrics: summarize(data.history, period.first, period.until) };
  }, [day, month, weekLocale, data.history]);
  const key = (month ? "month" : "week") + "-" + first;
  const score = metrics.quality === null ? "—" : metrics.quality.toFixed(1) + " / 5";
  const entries = drill ? metrics.entries.filter((i) => drill.bucket.ids.has(i.id)) : metrics.entries;
  const minutes = (ms: number) =>
    ms % minute === 0
      ? (ms / minute).toLocaleString(locale) + t(" min", " د")
      : ms < 1000
        ? t("< 1 sec", "أقل من ثانية")
        : digits(ms);
  const dateText = (d: string) =>
    new Date(d + "T12:00").toLocaleDateString(locale, { month: "short", day: "numeric" });
  const drillInto = (label: string, bucket?: Bucket) => {
    if (!bucket) return;
    setDrill({ label, bucket });
    document.getElementById("session-list")?.scrollIntoView({ block: "start" });
  };
  const most = Math.max(...Array.from(metrics.days.values(), (i) => i.ms), minute);
  const maxHour = Math.max(...Array.from(metrics.hours.values(), (i) => i.ms), minute);
  const [recorded, mark] = useState(false);
  const draft = useFormVersion([key, data.reviews[key], data.reviews[key + "-next"]], t);
  const show = (date: string) => {
    draft.reset();
    setDay(date);
    setDrill(null);
    mark(false);
  };
  return (
    <div className="op-stack">
      <div className="op-actions justify-between">
        <div className="op-row">
          <button
            className="icon-button"
            aria-label={t("Previous period", "الفترة اللي فاتت")}
            onClick={() => show(previous)}
          >
            <ChevronLeft className="rtl:rotate-180" />
          </button>
          <bdi>
            {dateText(first)} – {dateText(shiftDay(until, -1))} · {first.slice(0, 4)}
          </bdi>
          <button
            className="icon-button"
            aria-label={t("Next period", "الفترة الجاية")}
            disabled={until > localDay(now)}
            onClick={() => show(until)}
          >
            <ChevronRight className="rtl:rotate-180" />
          </button>
        </div>
        <div className="op-tabs max-w-64">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              aria-pressed={month === value}
              onClick={() => {
                setMonth(value);
                show(day);
              }}
            >
              {value ? t("Month", "شهر") : t("Week", "أسبوع")}
            </button>
          ))}
        </div>
      </div>
      <section className="op-panel report-totals">
        <div>
          <span className="subtle">{t("Active focus", "وقت التركيز")}</span>
          <strong>{minutes(metrics.total)}</strong>
        </div>
        <div>
          <span className="subtle">{t("Sessions", "الجلسات")}</span>
          <strong>{metrics.entries.length}</strong>
        </div>
        <div>
          <span className="subtle">{t("Self-rated quality", "تقييمك للتركيز")}</span>
          <strong>
            <bdi>{score}</bdi>
          </strong>
        </div>
      </section>
      <div className="today-grid items-start">
        <div className="op-stack">
          <section className="op-panel">
            <h2>{t("Daily focus", "التركيز كل يوم")}</h2>
            <div className="heatmap">
              {dates.map((date) => {
                const bucket = metrics.days.get(date);
                const intensity = (bucket?.ms ?? 0) / most;
                const label = dateText(date) + " · " + minutes(bucket?.ms ?? 0);
                return (
                  <button
                    key={date}
                    title={label}
                    aria-label={label}
                    disabled={!bucket}
                    style={{
                      backgroundColor: `color-mix(in srgb,var(--color-primary) ${intensity > 0.75 ? 100 : Math.round(intensity * 42)}%,var(--color-tint))`,
                      color: intensity > 0.75 ? "var(--color-on-primary)" : "var(--color-ink)",
                    }}
                    onClick={() => drillInto(label, bucket)}
                  >
                    {Number(date.slice(-2)).toLocaleString(locale)}
                  </button>
                );
              })}
            </div>
            <h2>{t("Time of day", "ساعات اليوم")}</h2>
            <div className="hour-chart" dir="ltr">
              {Array.from({ length: 24 }, (_, i) => {
                const bucket = metrics.hours.get(String(i));
                const label = i + ":00 · " + minutes(bucket?.ms ?? 0);
                return (
                  <button
                    key={i}
                    disabled={!bucket}
                    aria-label={label}
                    title={label}
                    onClick={() => drillInto(label, bucket)}
                  >
                    <span style={{ height: Math.max(2, ((bucket?.ms ?? 0) / maxHour) * 100) }} />
                    <small>{i % 4 === 0 ? i : ""}</small>
                  </button>
                );
              })}
            </div>
            <details>
              <summary>{t("View data table", "اعرض الجدول")}</summary>
              <table className="w-full">
                <thead>
                  <tr>
                    <th>{t("Day or hour", "اليوم أو الساعة")}</th>
                    <th>{t("Focus", "التركيز")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...dates.map((day) => ({ label: day, bucket: metrics.days.get(day) })),
                    ...Array.from(metrics.hours, ([h, bucket]) => ({ label: h + ":00", bucket })),
                  ].map(({ label, bucket }) => (
                    <tr key={label}>
                      <td>
                        <button
                          className="text-action"
                          disabled={!bucket}
                          onClick={() => drillInto(label, bucket)}
                        >
                          {label}
                        </button>
                      </td>
                      <td>{minutes(bucket?.ms ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>
          <GoalsList screen={screen} />
        </div>
        <div className="op-stack">
          <section className="op-panel">
            <h2>{t("Time breakdown", "توزيع الوقت")}</h2>
            <div className="op-tabs my-3">
              {(["tasks", "categories", "activities"] as const).map((k, i) => (
                <button key={k} aria-pressed={group === k} onClick={() => setGroup(k)}>
                  {[t("Task", "المهمة"), t("Category", "التصنيف"), t("Activity", "النشاط")][i]}
                </button>
              ))}
            </div>
            {!metrics.total && (
              <p className="subtle">
                {t("No recorded focus in this period.", "مفيش تركيز متسجّل في الفترة دي.")}
              </p>
            )}
            {[...metrics[group]]
              .sort((a, b) => b[1].ms - a[1].ms)
              .map(([id, bucket]) => {
                const task = group === "tasks" ? data.tasks.find((i) => i.id === id) : undefined;
                const title = task
                  ? nameOf(task, locale)
                  : group === "tasks"
                    ? t("Unassigned", "من غير مهمة")
                    : id || t("Uncategorized", "من غير تصنيف");
                return (
                  <div className="list-line" key={id}>
                    <button className="item-copy item-link" onClick={() => drillInto(title, bucket)}>
                      {title}
                      {!!task?.minutes && (
                        <small className="meta">
                          {t("Estimate", "المتوقع")} · {minutes(task.minutes * minute)}
                        </small>
                      )}
                      <progress aria-label={title} max={metrics.total} value={bucket.ms} />
                    </button>
                    <span className="subtle">{minutes(bucket.ms)}</span>
                  </div>
                );
              })}
          </section>
          <section className="op-panel">
            <h2>{t("Habit check-ins", "أيام العادات")}</h2>
            {data.habits
              .filter((h) => !h.archived)
              .map((h) => (
                <div className="list-line" key={h.id}>
                  <span className="item-copy">{nameOf(h, locale)}</span>
                  {dates.filter((d) => habitDone(data, h, d)).length} {t("days", "أيام")}
                </div>
              ))}
          </section>
          <section className="op-panel">
            <h2>{month ? t("Monthly review", "مراجعة الشهر") : t("Weekly review", "مراجعة الأسبوع")}</h2>
            <form
              key={draft.key}
              className="op-form"
              onChange={() => {
                draft.begin();
                mark(false);
              }}
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.stale) return;
                const f = new FormData(e.currentTarget);
                if (!String(f.get("reflection")).trim()) return;
                update({
                  reviews: {
                    ...data.reviews,
                    [key]: String(f.get("reflection")).trim(),
                    [key + "-next"]: String(f.get("next")).trim(),
                  },
                });
                draft.reset();
                mark(true);
              }}
            >
              <label>
                {t("What worked for you?", "إيه اللي نفع معاك؟")}
                <textarea name="reflection" maxLength={2000} required defaultValue={data.reviews[key]} />
              </label>
              <label>
                {t("Next step", "الخطوة الجاية")}
                <input name="next" maxLength={240} defaultValue={data.reviews[key + "-next"]} />
              </label>
              {draft.conflict}
              <button className="op-secondary" disabled={draft.stale}>
                {t("Save review", "احفظ المراجعة")}
              </button>
              {recorded && <p role="status">{t("Review added", "المراجعة اتضافت")}</p>}
            </form>
          </section>
        </div>
      </div>
      <div id="session-list">
        {drill && (
          <div className="op-row justify-between">
            <bdi>{drill.label}</bdi>
            <button className="text-action" onClick={() => setDrill(null)}>
              {t("Show all sessions", "كل الجلسات")}
            </button>
          </div>
        )}
        <History screen={screen} entries={entries} />
      </div>
    </div>
  );
}
