import { useState } from "react";
import { equivalent } from "../workspace/changes";
import { nameOf, type Block, type Data, type Screen } from "../workspace/model";

const last = "9998-12-31T23:59";

export function useBlockDraft({ data, locale }: Screen, block: Block) {
  const [draft, setDraft] = useState({ title: nameOf(block, locale), taskId: block.taskId, from: block.from, to: block.to });
  const [error, setError] = useState(false);
  const saved = data.blocks.find((item) => item.id === block.id);
  const [existing] = useState(!!saved);
  const stale = existing && !equivalent(block, saved);
  return {
    draft, error, existing, stale,
    set: (change: Partial<typeof draft>) => {
      setDraft((before) => ({ ...before, ...change }));
      setError(false);
    },
    save: (): Partial<Data> | null => {
      if (stale) return null;
      const { from, to, taskId } = draft;
      const task = data.tasks.find((item) => item.id === taskId);
      const title = draft.title.trim() || (task ? nameOf(task, locale) : "");
      if (!(from >= 0) || !(to > from) || to > +new Date(last) || !title
        || (taskId && (!task || (task.archived && block.taskId !== taskId)))) {
        setError(true);
        return null;
      }
      const next: Block = { ...block, ...(title !== nameOf(block, locale) ? { title, ar: undefined } : {}), taskId, from, to };
      return { blocks: [...data.blocks.filter((item) => item.id !== block.id), next] };
    },
    remove: (): Partial<Data> | null => stale ? null : { blocks: data.blocks.filter((item) => item.id !== block.id) },
  };
}
