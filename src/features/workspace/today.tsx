import { useSyncExternalStore } from "react";
import { scheduled } from "../progress/progress";
import { TaskList } from "../planning/tasks";
import { ArrowUpRight, BookOpen, Check, Footprints, Leaf, Plus, Target } from "lucide-react";
import { Timer } from "../focus/timer";
import { goalProgress, habitDone, localDay, minutesOn, nameOf, type Screen } from "./model";

export function HabitsList({ screen }: { screen: Screen }) {
  const { t, data, locale, update, now, go } = screen;
  const day = localDay(now);
  return (
    <section className="op-panel">
      <div className="op-row justify-between">
        <h2>{t("Habits", "العادات")}</h2>
        <button className="text-action" onClick={() => go("habits")}>
          {t("View all", "عرض الكل")}
          <ArrowUpRight size={16} />
        </button>
      </div>
      {data.habits
        .filter((h) => scheduled(h, day))
        .map((habit, index) => {
          const Icon = [Leaf, BookOpen, Footprints][index % 3]!;
          const done = habitDone(data, habit, day);
          const linked = done && !habit.checks.includes(day);
          return (
            <div key={habit.id} className="list-line">
              <div className="habit-icon">
                <Icon size={18} />
              </div>
              <div className="item-copy">
                {nameOf(habit, locale)}
                {linked && <small className="meta">{t("From focus", "من التركيز")}</small>}
              </div>
              <button
                className="check-box round"
                aria-label={nameOf(habit, locale)}
                role="checkbox"
                aria-checked={done}
                disabled={linked}
                onClick={() =>
                  update({
                    habits: data.habits.map((item) =>
                      item.id !== habit.id
                        ? item
                        : {
                            ...item,
                            checks: done ? item.checks.filter((c) => c !== day) : [...item.checks, day],
                          },
                    ),
                  })
                }
              >
                <span>{done ? <Check size={16} /> : <Plus size={15} />}</span>
              </button>
            </div>
          );
        })}
    </section>
  );
}

export function DailyFocus({ screen }: { screen: Screen }) {
  const { data, now, t, go } = screen;
  const minutes = Math.floor(minutesOn(data, localDay(now), now));
  return (
    <section className="daily-focus op-panel">
      <div className="op-row">
        <Target size={18} />
        <h2>{t("Daily focus", "تركيز النهارده")}</h2>
      </div>
      <button className="text-action" onClick={() => go("settings")}>
        <strong>{minutes}</strong> {data.daily > 0 && <>/ {data.daily}</>} {t("min", "دقيقة")}
      </button>
      {data.daily > 0 && (
        <progress
          value={Math.min(minutes, data.daily)}
          max={data.daily}
          aria-label={t("Daily focus", "تركيز النهارده")}
        />
      )}
    </section>
  );
}

export function GoalsList({ screen }: { screen: Screen }) {
  return (
    <section className="op-panel">
      <h2>{screen.t("My goals", "أهدافي")}</h2>
      {screen.data.goals.map((goal) => (
        <div key={goal.id} className="list-line">
          <Target size={20} />
          <div className="item-copy">
            {nameOf(goal, screen.locale)}
            <progress
              value={goalProgress(screen.data, goal)}
              max={1}
              aria-label={nameOf(goal, screen.locale)}
            />
          </div>
          {Math.round(goalProgress(screen.data, goal) * 100)}%
        </div>
      ))}
    </section>
  );
}

function subscribeWidth(listener: () => void) {
  const media = window.matchMedia("(max-width: 800px)");
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

export function usePhoneLayout() {
  return useSyncExternalStore(
    subscribeWidth,
    () => window.matchMedia("(max-width: 800px)").matches,
    () => false,
  );
}

export function Today({ screen, phone }: { screen: Screen; phone: boolean }) {
  const layout = screen.data.layouts?.[phone ? "phone" : "desktop"];
  if (layout) {
    const cards = {
      timer: <Timer screen={screen} />,
      daily: <DailyFocus screen={screen} />,
      tasks: <TaskList screen={screen} today />,
      habits: <HabitsList screen={screen} />,
      goals: <GoalsList screen={screen} />,
    };
    return (
      <div className="today-grid items-start">
        {layout
          .filter((w) => !w.hidden)
          .map((w) => (
            <div className={w.large ? (phone ? "widget-small" : "col-span-full") : ""} key={w.id}>
              {cards[w.id]}
            </div>
          ))}
      </div>
    );
  }
  return (
    <div className="today-grid">
      <div className="op-stack">
        <Timer screen={screen} />
        <DailyFocus screen={screen} />
      </div>
      <div className="op-stack">
        <TaskList screen={screen} today />
        <HabitsList screen={screen} />
      </div>
    </div>
  );
}
