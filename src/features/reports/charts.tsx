import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import type { Locale } from "@/lib/preferences";
import { digits, minute } from "../focus/clock";
import { colorStyle } from "../planning/category-controls";
import type { Translate } from "../workspace/model";
import { sortRows, type BreakdownRow, type Direction, type Metric, type NumericColumn } from "./breakdown";
import type { InsightChart } from "../workspace/model";

export type ChartRow = BreakdownRow & { name: string; color: string };
type Props = {
  rows: ChartRow[];
  locale: Locale;
  t: Translate;
  metric: Metric;
  onOpen: (row: ChartRow) => void;
  taskStats: boolean;
};

export function duration(ms: number, locale: Locale, t: Translate) {
  if (ms === 0 || ms % minute === 0) return (ms / minute).toLocaleString(locale) + t(" min", " د");
  return ms < 1000 ? t("< 1 sec", "أقل من ثانية") : digits(ms);
}

export function percent(share: number, locale: Locale) {
  return share.toLocaleString(locale, { style: "percent", maximumFractionDigits: 1 });
}

export function metricLabel(metric: Metric, t: Translate) {
  if (metric === "completed") return t("Completed tasks", "المهام اللي خلصت");
  if (metric === "primary") return t("Focus sessions", "جلسات التركيز");
  return t("Focused time", "وقت التركيز");
}

function Table({ rows, t, locale, metric, onOpen, taskStats }: Props) {
  type Key = NumericColumn | "name";
  const [sort, setSort] = useState<{ key: Key; order: Direction }>({ key: metric, order: "desc" });
  const ordered =
    sort.key === "name"
      ? rows.slice().sort((a, b) => a.name.localeCompare(b.name, locale) * (sort.order === "asc" ? 1 : -1))
      : sortRows(rows, sort.key, sort.order);
  const columns: [Key, string][] = [
    ["name", t("Name", "الاسم")],
    ["ms", t("Actual focus", "التركيز الفعلي")],
    ["share", t("Time share", "نسبة الوقت")],
    ["primary", t("Primary sessions", "جلسات أساسية")],
    ["sessions", t("Sessions involved", "جلسات ساهمت")],
    ["average", t("Avg. focus", "متوسط التركيز")],
  ];
  if (taskStats)
    columns.push(
      ["completed", t("Completed", "خلصت")],
      ["remaining", t("Open now", "مفتوحة دلوقتي")],
      ["estimate", t("Estimate", "المتوقع")],
    );
  function cell(row: ChartRow, key: Key) {
    if (key === "name")
      return (
        <button className="item-link" data-breakdown={row.id} onClick={() => onOpen(row)}>
          <span className="category-dot" style={colorStyle(row.color)} />
          <bdi>{row.name}</bdi>
        </button>
      );
    if (key === "share") return percent(row.share, locale);
    if ((key === "average" && !row.sessions) || (key === "estimate" && !row.estimate)) return "—";
    if (key === "ms" || key === "average" || key === "estimate")
      return <bdi>{duration(row[key], locale, t)}</bdi>;
    return row[key].toLocaleString(locale);
  }
  return (
    <div
      role="region"
      tabIndex={0}
      className="breakdown-scroll"
      aria-label={t("Sortable breakdown", "جدول التوزيع القابل للترتيب")}
    >
      <table>
        <caption className="sr-only">{metricLabel(metric, t)}</caption>
        <thead>
          <tr>
            {columns.map(([key, label]) => {
              const active = sort.key === key;
              const Icon = active ? (sort.order === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown;
              return (
                <th
                  scope="col"
                  key={key}
                  data-sort={key}
                  aria-sort={active ? (sort.order === "asc" ? "ascending" : "descending") : undefined}
                >
                  <button
                    onClick={() => setSort({ key, order: active && sort.order === "desc" ? "asc" : "desc" })}
                  >
                    {label}
                    <Icon size={14} aria-hidden="true" />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr key={row.id}>
              {columns.map(([key]) => (
                <td key={key}>{cell(row, key)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Chart({ chart, ...props }: Props & { chart: InsightChart }) {
  const { rows, t, locale, metric, onOpen, taskStats } = props;
  const [highlight, setHighlight] = useState<string | null>(null);
  const total = rows.reduce((sum, row) => sum + row[metric], 0);
  const visible = sortRows(
    rows.filter((r) => r[metric] > 0),
    metric,
    "desc",
  );
  const format = (n: number) => (metric === "ms" ? duration(n, locale, t) : n.toLocaleString(locale));
  const label = metricLabel(metric, t);
  const zero =
    metric === "completed"
      ? t("No tasks were completed in this selection.", "مفيش مهام خلصت في الاختيار ده.")
      : t("No recorded focus in this selection.", "مفيش تركيز متسجّل في الاختيار ده.");
  const offsets = [0];
  for (const row of visible) offsets.push(offsets.at(-1)! + row[metric]);
  return (
    <>
      <div className="breakdown-total" aria-live="polite">
        <span className="subtle">{label}</span>
        <strong data-total={metric} data-value={total}>
          <bdi>{format(total)}</bdi>
        </strong>
      </div>
      {!total && <p className="subtle my-3">{zero}</p>}
      {chart === "table" && !!rows.length && <Table key={metric} {...props} />}
      {chart !== "table" && total > 0 && (
        <div className={chart === "donut" ? "donut-layout" : ""}>
          {chart === "donut" && (
            <div className="breakdown-donut">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                {visible.map((row, index) => {
                  const share = (row[metric] / total) * 100;
                  const muted = highlight !== null && highlight !== row.id;
                  return (
                    <circle
                      key={row.id}
                      cx="60"
                      cy="60"
                      r="47"
                      pathLength="100"
                      fill="none"
                      transform="rotate(-90 60 60)"
                      strokeDasharray={share + " " + (100 - share)}
                      strokeDashoffset={(-offsets[index]! / total) * 100}
                      strokeWidth={highlight === row.id ? 21 : 17}
                      style={colorStyle(row.color)}
                      data-value={row[metric]}
                      opacity={muted ? 0.55 : 1}
                      onMouseEnter={() => setHighlight(row.id)}
                      onMouseLeave={() => setHighlight(null)}
                      onClick={() => onOpen(row)}
                    >
                      <title>
                        {row.name} · {format(row[metric])} · {percent(row[metric] / total, locale)}
                      </title>
                    </circle>
                  );
                })}
              </svg>
              <bdi>{format(total)}</bdi>
            </div>
          )}
          <div className="breakdown-legend">
            {visible.map((row) => (
              <button
                className="breakdown-link"
                key={row.id}
                data-breakdown={row.id}
                style={colorStyle(row.color)}
                onClick={() => onOpen(row)}
                onMouseEnter={() => setHighlight(row.id)}
                onMouseLeave={() => setHighlight(null)}
                onFocus={() => setHighlight(row.id)}
                onBlur={() => setHighlight(null)}
              >
                <span className="breakdown-label">
                  <span>
                    <span className="category-dot" />
                    <bdi>{row.name}</bdi>
                  </span>
                  <bdi>
                    {format(row[metric])} <small>· {percent(row[metric] / total, locale)}</small>
                  </bdi>
                </span>
                {chart === "bars" && <progress aria-label={row.name} max={total} value={row[metric]} />}
              </button>
            ))}
          </div>
        </div>
      )}
      {(metric === "primary" || chart === "table") && (
        <p className="meta mt-3">
          {t(
            "Each session counts once under its longest matching contribution. A tie goes to the first interval.",
            "كل جلسة بتتحسب مرة واحدة مع أطول وقت مطابق. لو الوقت متساوي بنحسب أول فترة.",
          )}
        </p>
      )}
      {chart === "table" && taskStats && (
        <p className="meta">
          {t(
            "Open tasks are current. Estimates cover tasks due, completed or worked on in this period. A dash means no estimate or no sessions.",
            "المفتوحة هي المهام الحالية. التقدير للمهام اللي ميعادها أو إنجازها أو الشغل عليها في الفترة دي. الشرطة معناها مفيش تقدير أو جلسات.",
          )}
        </p>
      )}
    </>
  );
}

export function RowDetails({
  row,
  t,
  locale,
  taskStats,
}: Pick<Props, "t" | "locale" | "taskStats"> & { row: ChartRow }) {
  const time = (ms: number) => duration(ms, locale, t);
  const items = [
    [t("Focused time", "وقت التركيز"), time(row.ms)],
    [t("Time share", "نسبة الوقت"), percent(row.share, locale)],
    [t("Sessions involved", "جلسات ساهمت"), row.sessions.toLocaleString(locale)],
    [t("Avg. per session", "المتوسط لكل جلسة"), row.sessions ? time(row.average) : "—"],
  ];
  if (taskStats)
    items.push(
      [t("Completed", "خلصت"), row.completed.toLocaleString(locale)],
      [t("Open now", "مفتوحة دلوقتي"), row.remaining.toLocaleString(locale)],
      [t("Estimate", "المتوقع"), row.estimate ? time(row.estimate) : "—"],
    );
  return (
    <dl className="breakdown-details">
      {items.map(([title, value]) => (
        <div key={title}>
          <dt className="meta">{title}</dt>
          <dd>
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}
