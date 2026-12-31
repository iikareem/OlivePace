import { memo, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, Play, Plus } from "lucide-react";
import { blocksOn } from "@/features/planning/planning";
import { weekFor } from "@/features/progress/progress";
import { dayStart, localDay, nameOf, shiftDay } from "@/features/workspace/model";
import type { Locale } from "@/lib/preferences";
import { startBlock, useBlockMenu } from "../menus";
import { IconButton } from "../parts/icon-button";
import type { MacScreen } from "../shell";
import { DateChoice, spanText } from "../smart/choices";
import { clockText, dateText, numerals, taskCount, timeText, words } from "../text";
import { dayMinutes, layoutDay } from "../timeline";

const minute = 60_000;
const hour = 42;
const above = 8;
const px = (minutes: number) => minutes * hour / 60;

// The lines of a day and, between them, its free half hours.
const Hours = memo(function Hours({ day, locale, add }: { day: string; locale: Locale; add: (from: number) => void }) {
  const t = words(locale);
  const start = dayStart(day);
  const minutes = dayMinutes(day);
  return (
    <>
      {Array.from({ length: minutes / 60 }, (_, index) => (
        <div key={index} className="hr" style={{ top: px(index * 60) + above }}><span className="num">{clockText(start + index * 60 * minute, locale)}</span></div>
      ))}
      {Array.from({ length: minutes / 30 }, (_, index) => {
        const from = start + index * 30 * minute;
        return (
          <button key={index} type="button" className="slot" tabIndex={-1} style={{ top: px(index * 30) + above, height: px(30) }}
            aria-label={`${t("Add a time block at", "ضيف فترة الساعة")} ${clockText(from, locale)}`} onClick={() => add(from)} />
        );
      })}
    </>
  );
});

export function Calendar({ screen }: { screen: MacScreen }) {
  const { data, t, locale, now } = screen;
  const today = localDay(now);
  // Nothing picked means today, which also carries on past midnight.
  const [picked, setPicked] = useState<string | null>(null);
  const [due, showDue] = useState(false);
  const day = picked ?? today;
  const go = (date: string) => setPicked(date && date !== today ? date : null);
  const menu = useBlockMenu(screen);
  const scroll = useRef<HTMLDivElement>(null);
  const tasks = data.tasks.filter((task) => task.date === day && !task.done && !task.archived);
  const byTask = new Map(data.tasks.map((task) => [task.id, task]));
  const colors = new Map(data.categories?.map((category) => [category.id, category.color]));
  const start = dayStart(day);
  // Opens around the time it is or the first block that starts on this day, whichever is earlier.
  const place = useEffectEvent(() => {
    const starts = data.blocks.filter((block) => localDay(block.from) === day).map((block) => (block.from - start) / minute);
    const from = Math.min((now - dayStart(today)) / minute, ...starts);
    if (scroll.current) scroll.current.scrollTop = px(Math.max(0, Math.floor((from - 30) / 60) * 60));
  });
  useLayoutEffect(() => place(), [day]);
  const latest = useRef(screen);
  useLayoutEffect(() => { latest.current = screen; });
  const [add] = useState(() => (from: number) =>
    latest.current.open({ kind: "block", item: { id: crypto.randomUUID(), title: "", from, to: from + 60 * minute } }));
  const rtl = locale === "ar-EG";
  const Before = rtl ? ChevronRight : ChevronLeft;
  const After = rtl ? ChevronLeft : ChevronRight;
  const when = day === today ? t("today", "النهارده") : dateText(day, locale, { day: "numeric", month: "long" });
  return (
    <aside className="cal" aria-label={t("Calendar", "التقويم")}>
      <div className="row head">
        <DateChoice locale={locale} label={t("Go to a date", "روح لتاريخ")} must data={data} now={now} value={day} onChange={go}
          button={<b>{dateText(day, locale, { month: "long", year: "numeric" })}</b>} />
        <span className="sp" />
        <IconButton label={t("Previous week", "الأسبوع اللي فات")} onClick={() => go(shiftDay(day, -7))}><Before className="i" /></IconButton>
        <IconButton label={t("Next week", "الأسبوع الجاي")} onClick={() => go(shiftDay(day, 7))}><After className="i" /></IconButton>
        <IconButton label={t("Add a time block", "ضيف فترة")} onClick={() => screen.add("block", undefined, day === today ? undefined : { date: day })}><Plus className="i" /></IconButton>
      </div>
      <div className="wk num">
        {weekFor(day, data.weekLocale ?? locale).map((date) => {
          const busy = blocksOn(data.blocks, date).length > 0;
          return (
            <button key={date} type="button" className={date === day ? "s" : undefined} aria-pressed={date === day} aria-current={date === today ? "date" : undefined}
              aria-label={dateText(date, locale, { weekday: "long", day: "numeric", month: "long" }) + (busy ? t(", has time blocks", "، فيه فترات") : "")}
              onClick={() => go(date)}>
              <span className="cap" data-letter={dateText(date, locale, { weekday: "narrow" })} />{numerals(Number(date.slice(8)), locale)}
              {busy && date !== day ? <i /> : null}
            </button>
          );
        })}
      </div>
      <button type="button" className="cap due" aria-expanded={due && tasks.length > 0} disabled={!tasks.length} onClick={() => showDue(!due)}>
        <Clock className="i" />
        {tasks.length ? `${t(`Due ${when}`, `ميعادها ${when}`)}: ${taskCount(tasks.length, locale)}` : t(`Nothing due ${when}`, `مفيش مهام ميعادها ${when}`)}
      </button>
      {due && tasks.length ? (
        <div className="duelist" role="list">
          {tasks.map((task) => (
            <div key={task.id} role="listitem">
              <button type="button" className="li" onClick={() => screen.open({ kind: "task", item: task })} title={nameOf(task, locale)}>
                <span className="cd" style={{ ["--c" as string]: colors.get(task.categoryId ?? "") ?? "var(--quiet)" }} />
                <span className="t line1" dir="auto">{nameOf(task, locale)}</span>
                {task.dueTime ? <span className="cap num">{timeText(task.dueTime, locale)}</span> : null}
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="hours" ref={scroll} tabIndex={-1} role="group" aria-label={t("Time blocks", "فترات اليوم")}>
        <div className="whole" style={{ height: px(dayMinutes(day)) + above }}>
          <Hours day={day} locale={locale} add={add} />
          {day === today ? <div className="nowl" style={{ top: px((now - start) / minute) + above }} /> : null}
          <div className="blocks">
            {layoutDay(data.blocks, day).map(({ block, top, height, column, columns }) => {
              const task = byTask.get(block.taskId ?? "");
              const title = nameOf(block, locale);
              const time = spanText(block.from, block.to, locale);
              const lost = !!task?.archived;
              return (
                <div key={block.id} className={`blk${height < 24 ? " short tiny" : height < 30 ? " short" : ""}`} data-block={block.id} onContextMenu={(event) => menu(event, block)}
                  style={{
                    ["--c" as string]: colors.get(task?.categoryId ?? "") ?? "var(--secondary)", top: px(top) + above + 1, height: px(height) - 1.5,
                    insetInlineStart: `${column / columns * 100}%`, width: `calc(${100 / columns}% - ${column < columns - 1 ? 2 : 0}px)`,
                  }}>
                  <button type="button" className="open" title={[title, time, lost && t("Restore this task or edit the block to focus.", "رجّع المهمة أو عدّل الفترة عشان تبدأ التركيز.")].filter(Boolean).join("\n")}
                    aria-label={`${title}${t(",", "،")} ${time}`} onClick={() => screen.open({ kind: "block", item: block })}>
                    <span className="line1" dir="auto">{title}</span>{" "}
                    {height >= 45 ? <span className="cap num line1">{time}</span> : null}
                  </button>
                  <button type="button" className="play" disabled={lost} aria-label={`${t("Start focus", "ابدأ التركيز")} · ${title}`} title={t("Start focus", "ابدأ التركيز")}
                    onClick={() => startBlock(screen, block)}><Play className="i" /></button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
