import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ChartNoAxesColumn, ChartPie, Table2 } from "lucide-react";
import { History } from "../focus/history";
import { categoryColors } from "../planning/categories";
import { categoryLabel, colorStyle } from "../planning/category-controls";
import { nameOf, type Data, type InsightGroup, type Screen } from "../workspace/model";
import { breakdown, filterRow, metricAllowed, type BreakdownRow, type Metric } from "./breakdown";
import { Chart, RowDetails, duration, metricLabel, type ChartRow } from "./charts";
import { summarize, type Scope, type Window } from "./metrics";

type Filters = {
  group: InsightGroup;
  metric: Metric;
  selected: string[];
};

export function ReportControls({
  screen,
  filters,
  chooseMetric,
  chooseCategories,
}: {
  screen: Screen;
  filters: Filters;
  chooseMetric: (value: Metric) => void;
  chooseCategories: (ids: string[]) => void;
}) {
  const { data, update, t } = screen;
  const { group, metric, selected } = filters;
  return (
    <div className="report-controls">
      <div>
        <div className="meta" id="group-label">
          {t("Group by", "جمّع حسب")}
        </div>
        <div className="op-tabs" role="group" aria-labelledby="group-label">
          {(["tasks", "categories", "activities"] as const).map((k, i) => (
            <button
              key={k}
              data-group={k}
              aria-pressed={group === k}
              onClick={() => {
                if (!metricAllowed(k, metric)) chooseMetric("ms");
                if (group !== k) update({ insightGroup: k });
              }}
            >
              {[t("Task", "المهمة"), t("Category", "التصنيف"), t("Activity", "النشاط")][i]}
            </button>
          ))}
        </div>
      </div>
      <label className="meta">
        {t("Metric", "المقياس")}
        <select
          name="metric"
          className="op-input"
          value={metric}
          onChange={(e) => chooseMetric(e.target.value as Metric)}
        >
          {(["ms", "completed", "primary"] as const)
            .filter((k) => metricAllowed(group, k))
            .map((k) => (
              <option key={k} value={k}>
                {metricLabel(k, t)}
              </option>
            ))}
        </select>
      </label>
      <details className="category-filter">
        <summary>
          {t("Filter categories", "فلتر التصنيفات")} · {selected.length || t("All", "الكل")}
        </summary>
        <div className="op-actions">
          {[...(data.categories ?? []), undefined].map((c) => {
            const id = c?.id ?? "";
            return (
              <label key={id} className="filter-category">
                <input
                  type="checkbox"
                  checked={selected.includes(id)}
                  onChange={(e) =>
                    chooseCategories(
                      e.target.checked ? [...selected, id] : selected.filter((key) => key !== id),
                    )
                  }
                />
                <span className="category-dot" style={colorStyle(c?.color)} />
                <bdi>{categoryLabel(t, c)}</bdi>
              </label>
            );
          })}
          {!!selected.length && (
            <button className="text-action" onClick={() => chooseCategories([])}>
              {t("Clear filter", "شيل الفلتر")}
            </button>
          )}
        </div>
      </details>
    </div>
  );
}

function namedRows(rows: BreakdownRow[], group: InsightGroup, screen: Screen): ChartRow[] {
  const { data, locale, t } = screen;
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const categories = new Map(data.categories?.map((c) => [c.id, c]));
  return rows.map((row, index) => {
    const task = tasks.get(row.id);
    const category = categories.get(row.id);
    const name =
      group === "categories"
        ? categoryLabel(t, category)
        : group === "tasks"
          ? task
            ? nameOf(task, locale)
            : t("Unassigned", "من غير مهمة")
          : row.id || t("No activity", "من غير نشاط");
    const color =
      group === "categories"
        ? (category?.color ?? "var(--color-secondary)")
        : categoryColors[index % categoryColors.length]!;
    return { ...row, name, color };
  });
}

// Recompute each level from the current records, including after a remote
// rename or correction. A path stores identifiers, never cached totals.
function explore(data: Pick<Data, "history" | "tasks">, period: Window, filters: Filters, path: string[]) {
  const { first, until } = period;
  let group = filters.group;
  let scope: Scope = { categories: filters.selected };
  const root = breakdown(data, first, until, group, scope);
  let result = root;
  const trail: { row: BreakdownRow; group: InsightGroup }[] = [];
  for (const id of path) {
    const row = result.rows.find((item) => item.id === id);
    if (!row) break;
    trail.push({ group, row });
    scope = filterRow(scope, group, row, filters.metric);
    if (group === "tasks") break;
    group = "tasks";
    result = breakdown(data, first, until, group, scope);
  }
  const leaf = trail.at(-1)?.group === "tasks";
  const metrics = leaf ? summarize(data.history, first, until, scope) : result.metrics;
  return { root, rows: result.rows, group, trail, leaf, metrics };
}

type Props = {
  screen: Screen;
  period: Window;
  filters: Filters;
  children: (metrics: ReturnType<typeof summarize>) => ReactNode;
};

export function Explorer({ screen, period, filters, children }: Props) {
  const { first, until } = period;
  const { group, selected, metric } = filters;
  const { t, locale, update, data } = screen;
  const { tasks, history } = data;
  const key = JSON.stringify([first, until, group, metric, selected]);
  const [drill, setDrill] = useState({ key, path: [] as string[] });
  const view = useMemo(
    () =>
      explore(
        { tasks, history },
        { first, until },
        { group, selected, metric },
        key === drill.key ? drill.path : [],
      ),
    [tasks, history, first, until, group, selected, metric, key, drill],
  );
  const chart = data.insightChart ?? "bars";
  const path = view.trail.map((entry) => entry.row.id);
  const active = view.trail.at(-1);
  const current = active && namedRows([active.row], active.group, screen)[0];
  const rows = namedRows(view.rows, view.group, screen);
  const taskStats = group !== "activities";
  const { quality, total, entries } = view.root.metrics;
  const open = (path: string[]) => {
    setDrill({ key, path });
    const title = document.getElementById("breakdown-title");
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: "start" });
  };
  return (
    <>
      <section className="op-panel report-totals">
        <div>
          <span className="subtle">{t("Active focus", "وقت التركيز")}</span>
          <strong>{duration(total, locale, t)}</strong>
        </div>
        <div>
          <span className="subtle">{t("Sessions", "الجلسات")}</span>
          <strong>{entries.length.toLocaleString(locale)}</strong>
        </div>
        <div>
          <span className="subtle">{t("Self-rated quality", "تقييمك للتركيز")}</span>
          <strong>
            <bdi>{quality === null ? "—" : quality.toFixed(1) + " / 5"}</bdi>
          </strong>
        </div>
      </section>
      <section className="op-panel report-breakdown" data-depth={path.length}>
        <div className="op-actions justify-between">
          <h2 id="breakdown-title" tabIndex={-1}>
            {t("Time breakdown", "توزيع الوقت")}
          </h2>
          {!view.leaf && (
            <div className="op-tabs chart-switch" role="group" aria-label={t("Visualization", "طريقة العرض")}>
              {(["bars", "donut", "table"] as const).map((value, i) => {
                const Icon = [ChartNoAxesColumn, ChartPie, Table2][i]!;
                return (
                  <button
                    key={value}
                    data-chart={value}
                    aria-pressed={chart === value}
                    onClick={() => {
                      if (chart !== value) update({ insightChart: value });
                    }}
                  >
                    <Icon size={16} />
                    {[t("Bars", "شرايط"), t("Donut", "دائرة"), t("Table", "جدول")][i]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {current && (
          <>
            <div className="op-actions drill-trail">
              <button className="text-action" onClick={() => open(path.slice(0, -1))}>
                <ArrowLeft size={16} className="rtl:rotate-180" />
                {t("Back", "رجوع")}
              </button>
              {view.trail.map((entry) => {
                const part = namedRows([entry.row], entry.group, screen)[0]!;
                return (
                  <strong key={entry.group}>
                    <span className="category-dot" style={colorStyle(part.color)} />
                    <bdi>{part.name}</bdi>
                  </strong>
                );
              })}
            </div>
            <RowDetails row={current} t={t} locale={locale} taskStats={taskStats} />
            {!view.leaf && <h3>{t("Tasks", "المهام")}</h3>}
          </>
        )}
        {!view.leaf && (
          <Chart
            key={JSON.stringify([key, path, chart])}
            rows={rows}
            locale={locale}
            t={t}
            chart={chart}
            metric={metric}
            taskStats={taskStats}
            onOpen={(row) => open([...path, row.id])}
          />
        )}
      </section>
      {view.leaf && (
        <History screen={screen} entries={view.metrics.entries} portions={view.metrics.portions} />
      )}
      <div hidden={!!path.length}>{children(view.root.metrics)}</div>
    </>
  );
}
