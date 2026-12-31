import { useState } from "react";
import { currentTime } from "../sync/clock-source";
import { useDraft } from "../workspace/use-draft";
import { localDay, nameOf, type Data, type Habit, type Screen } from "../workspace/model";
import { changeSchedule, targetLimit } from "./progress";
import { saveLinks, shownLinks } from "./task-links";

// These make one rule together: a half from each device would be a rule nobody chose.
const rule = ["days", "period", "target", "every", "previous", "since"] as const;

export function useHabitDraft({ data, t, locale }: Screen, habit: Habit) {
  const { existing, merge, canRemove, conflict } = useDraft(habit, data.habits, t);
  const [openedTasks] = useState(data.tasks);
  const [error, setError] = useState(false);
  const [draft, setDraft] = useState(() => ({
    title: nameOf(habit, locale), days: habit.days, target: habit.target, links: shownLinks(data.tasks, "habits", habit.id),
  }));
  return {
    draft, error, existing, conflict, limit: targetLimit(habit.period, draft.days, habit.every),
    set: (change: Partial<typeof draft>) => {
      setDraft((before) => ({ ...before, ...change }));
      setError(false);
    },
    save: (): Partial<Data> | null => {
      const { days, target, links } = draft;
      const title = draft.title.trim();
      if (!title || !days.length || target > targetLimit(habit.period, days, habit.every)) {
        setError(true);
        return null;
      }
      const day = localDay(currentTime());
      const next = merge({
        // A new rule counts from today. What was reached under the old one stays.
        ...changeSchedule(existing ? habit : { ...habit, since: day }, { days, target, period: habit.period, every: habit.every }, day),
        ...(title !== nameOf(habit, locale) ? { title, ar: undefined } : {}),
      }, rule);
      return next && {
        habits: existing ? data.habits.map((item) => (item.id === habit.id ? next : item)) : [...data.habits, next],
        tasks: saveLinks(data.tasks, "habits", habit.id, links, openedTasks),
      };
    },
    archive: (): Partial<Data> | null => canRemove()
      ? { habits: data.habits.map((item) => (item.id === habit.id ? { ...item, archived: true } : item)) } : null,
  };
}
