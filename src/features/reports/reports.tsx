import { useFormVersion } from "../workspace/use-draft";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { History } from "../focus/history";
import { minute } from "../focus/clock";
import { localDay, nameOf, shiftDay, type Screen } from "../workspace/model";
import { GoalsList } from "../workspace/today";
import { ranges, reportPeriod, reportWindow, summarize, type ReportRange, type Window } from "./metrics";
import { Explorer, ReportControls } from "./explorer";
import { metricAllowed, type Metric } from "./breakdown";
import { duration } from "./charts";
import "./reports.css";

export function Reports({ screen }: { screen: Screen }) {
  const { data, t, locale, now } = screen;
  const today = localDay(now);
  const weekLocale = data.weekLocale ?? locale;
  const [range, setRange] = useState<ReportRange>("week");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [choice, chooseMetric] = useState<Metric>("ms");
  const [selection, chooseCategories] = useState<string[]>([]);
  const group = data.insightGroup ?? "tasks";
  const metric = metricAllowed(group, choice) ? choice : "ms";
  const selected = useMemo(
    () => selection.filter((id) => !id || data.categories?.some((c) => c.id === id)),
    [selection, data.categories],
  );
  const filters = { group, metric, selected };
  const period = useMemo(
    () => reportWindow(today, range, weekLocale, start, end),
    [today, range, weekLocale, start, end],
  );
  const week = reportPeriod(period?.first ?? today, false, weekLocale);
  const month = reportPeriod(period?.first ?? today, true, weekLocale);
  const isWeek = period?.first === week.first && period.until === week.until;
  const isMonth = period?.first === month.first && period.until === month.until;
  const review = isWeek ? "week" : isMonth ? "month" : null;
  const span = isMonth ? month : week;
  const showPeriod = (day: string, monthly: boolean) => {
    const next = reportPeriod(day, monthly, weekLocale);
    const current = reportPeriod(today, monthly, weekLocale);
    if (next.first === current.first) setRange(monthly ? "month" : "week");
    else if (next.first === current.previous) setRange(monthly ? "lastMonth" : "lastWeek");
    else {
      setRange("custom");
      setStart(next.first);
      setEnd(shiftDay(next.until, -1));
    }
  };
  const labels = [
    t("Today", "النهارده"),
    t("Yesterday", "امبارح"),
    t("This week", "الأسبوع ده"),
    t("Last week", "الأسبوع اللي فات"),
    t("This month", "الشهر ده"),
    t("Last month", "الشهر اللي فات"),
    t("This year", "السنة دي"),
    t("Custom range", "فترة محددة"),
  ];
  const dateLabel = (d: string) =>
    new Date(d + "T12:00").toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
  return (
    <div className="op-stack">
      <section className="op-panel insights-controls" aria-label={t("Report filters", "فلاتر التقارير")}>
        <div className="op-actions justify-between">
          <label className="meta range-select">
            {t("Date range", "الفترة")}
            <select
              className="op-input"
              name="range"
              value={range}
              onChange={(e) => {
                const choice = e.target.value as ReportRange;
                if (choice === "custom" && period) {
                  setStart(period.first);
                  setEnd(shiftDay(period.until, -1));
                }
                setRange(choice);
              }}
            >
              {ranges.map((option, i) => (
                <option key={option} value={option}>
                  {labels[i]}
                </option>
              ))}
            </select>
          </label>
          <div className="op-row range-title">
            {review && (
              <button
                className="icon-button"
                disabled={span.previous < "1900-01-01"}
                aria-label={t("Previous period", "الفترة اللي فاتت")}
                onClick={() => showPeriod(span.previous, isMonth)}
              >
                <ChevronLeft className="rtl:rotate-180" />
              </button>
            )}
            {period && (
              <bdi>
                {dateLabel(period.first)}
                {period.until !== shiftDay(period.first, 1) && " – " + dateLabel(shiftDay(period.until, -1))}
              </bdi>
            )}
            {review && (
              <button
                className="icon-button"
                disabled={span.until > today}
                aria-label={t("Next period", "الفترة الجاية")}
                onClick={() => showPeriod(span.until, isMonth)}
              >
                <ChevronRight className="rtl:rotate-180" />
              </button>
            )}
          </div>
          <div className="op-tabs range-switch">
            <button aria-pressed={isWeek} onClick={() => showPeriod(today, false)}>
              {t("Week", "أسبوع")}
            </button>
            <button aria-pressed={isMonth} onClick={() => showPeriod(today, true)}>
              {t("Month", "شهر")}
            </button>
          </div>
        </div>
        {range === "custom" && (
          <div className="op-form form-grid custom-dates">
            <label>
              {t("From", "من")}
              <input
                name="fromDate"
                type="date"
                required
                min="1900-01-01"
                max="9998-12-31"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              {t("Through", "لحد")}
              <input
                name="toDate"
                type="date"
                required
                min="1900-01-01"
                max="9998-12-31"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
          </div>
        )}
        <ReportControls
          screen={screen}
          filters={filters}
          chooseMetric={chooseMetric}
          chooseCategories={chooseCategories}
        />
      </section>
      {period ? (
        <Explorer screen={screen} period={period} filters={filters}>
          {(metrics) => (
            <Trends
              key={period.first + period.until}
              screen={screen}
              metrics={metrics}
              period={period}
              review={review}
              selected={selected}
            />
          )}
        </Explorer>
      ) : (
        <p role="alert">
          {t("Choose a start and an end on or after that date.", "اختار بداية ونهاية في نفس اليوم أو بعده.")}
        </p>
      )}
    </div>
  );
}

type TrendsProps = {
  screen: Screen;
  period: Window;
  metrics: ReturnType<typeof summarize>;
  review: "week" | "month" | null;
  selected: string[];
};

function Trends({ screen, period, metrics, review, selected }: TrendsProps) {
  const { data, update, t, locale } = screen;
  const { first, until } = period;
  const [drill, setDrill] = useState<{ label: string; day?: string; hour?: number } | null>(null);
  const detail = useMemo(
    () =>
      drill
        ? summarize(data.history, first, until, {
            categories: selected,
            day: drill.day,
            hour: drill.hour,
          })
        : metrics,
    [drill, first, until, data.history, selected, metrics],
  );
  const month = review === "month";
  const key = (month ? "month" : "week") + "-" + first;
  const minutes = (ms: number) => duration(ms, locale, t);
  const dateText = (d: string) =>
    new Date(d + "T12:00").toLocaleDateString(locale, {
      year: first.slice(0, 4) === until.slice(0, 4) ? undefined : "numeric",
      month: "short",
      day: "numeric",
    });
  const drillInto = (label: string, value: string | number) => {
    setDrill(typeof value === "number" ? { label, hour: value } : { label, day: value });
    document.getElementById("session-list")?.scrollIntoView({ block: "start" });
    document.getElementById("session-list")?.focus({ preventScroll: true });
  };
  const most = Math.max(...Array.from(metrics.days.values(), (i) => i.ms), minute);
  const maxHour = Math.max(...Array.from(metrics.hours.values(), (i) => i.ms), minute);
  const [recorded, mark] = useState(false);
  const draft = useFormVersion([key, data.reviews[key], data.reviews[key + "-next"]], t);
  const dates = useMemo(() => {
    const days: string[] = [];
    for (let d = first; d < until && days.length <= 35; d = shiftDay(d, 1)) days.push(d);
    return days.length > 35 ? [...metrics.days.keys()].sort() : days;
  }, [first, until, metrics.days]);
  const longRange = shiftDay(first, 35) < until;
  return (
    <div className="op-stack">
      <div className="today-grid items-start">
        <div className="op-stack">
          <section className="op-panel">
            <h2>{t("Daily focus", "التركيز كل يوم")}</h2>
            {longRange && (
              <p className="meta">{t("Days with recorded focus", "الأيام اللي فيها تركيز متسجّل")}</p>
            )}
            <div className={longRange ? "heatmap long-range" : "heatmap"}>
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
                    onClick={() => drillInto(dateText(date), date)}
                  >
                    {longRange ? dateText(date) : Number(date.slice(-2)).toLocaleString(locale)}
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
                    onClick={() => drillInto(i + ":00", i)}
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
                          onClick={() =>
                            drillInto(label, label.endsWith(":00") ? Number(label.split(":")[0]) : label)
                          }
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
            <h2>{t("Habit check-ins", "أيام العادات")}</h2>
            {data.habits
              .filter((h) => !h.archived)
              .map((h) => (
                <div className="list-line" key={h.id}>
                  <span className="item-copy">{nameOf(h, locale)}</span>
                  {
                    new Set(
                      [
                        ...h.checks,
                        ...data.history.filter((e) => e.habitIds?.includes(h.id)).map((e) => e.day),
                      ].filter((d) => d >= first && d < until),
                    ).size
                  }{" "}
                  {t("days", "أيام")}
                </div>
              ))}
          </section>
          {review && (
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
          )}
        </div>
      </div>
      <div id="session-list" tabIndex={-1}>
        {drill && (
          <div className="op-row justify-between">
            <bdi>{drill.label}</bdi>
            <button className="text-action" onClick={() => setDrill(null)}>
              {t("Show all sessions", "كل الجلسات")}
            </button>
          </div>
        )}
        <History screen={screen} entries={detail.entries} portions={detail.portions} />
      </div>
    </div>
  );
}
