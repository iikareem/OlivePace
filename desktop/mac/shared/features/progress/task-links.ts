import type { Task } from "../workspace/model";
import { linkTasks } from "./progress";

type Kind = "habits" | "goals";

export const shownLinks = (tasks: Task[], kind: Kind, id: string) =>
  tasks.filter((task) => !task.archived && task[kind]?.includes(id)).map((task) => task.id);

// An archived task is not shown, but it keeps its link when another device restores it meanwhile.
export function saveLinks(tasks: Task[], kind: Kind, id: string, chosen: string[], opened: Task[]) {
  const hidden = opened.filter((task) => task.archived && task[kind]?.includes(id)).map((task) => task.id);
  return linkTasks(tasks, kind, id, [...chosen, ...hidden], opened);
}
