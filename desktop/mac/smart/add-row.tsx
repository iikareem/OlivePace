import { useEffect, useRef } from "react";
import { Plus, TriangleAlert } from "lucide-react";
import { currentTime } from "@/features/sync/clock-source";
import type { Task } from "@/features/workspace/model";
import { useDraft } from "../sheets/open";
import type { MacScreen } from "../shell";
import { Recognised } from "./chips";
import { Line } from "./line";
import type { Kind } from "./parse";
import { problemText, useEntry } from "./use-entry";

// A permanent row at the end of a list. Return adds and leaves it ready for the next one.
// With "leave" the row was only asked for, so it goes away again when nothing is typed in it.
export function AddRow({ screen, hint, preset, kind = "task", className = "li add", leave }: {
  screen: MacScreen;
  hint: string;
  preset?: Partial<Task>;
  kind?: Kind;
  className?: string;
  leave?: () => void;
}) {
  const { data, now, locale } = screen;
  const entry = useEntry({ data, now, locale, draft: { kind, text: "", overrides: { preset } } });
  useDraft(!!entry.text);
  const field = useRef<HTMLInputElement>(null);
  const asked = !!leave;
  useEffect(() => { if (asked) field.current?.focus(); }, [asked]);
  const add = () => {
    const done = entry.submit(currentTime());
    if (done) screen.commit(done.patch, done.message);
  };
  return (
    <>
      <div className={className} onBlur={() => { if (!entry.text) leave?.(); }}
        onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) leave?.(); }} onMouseDown={(event) => {
        if (event.target === field.current) return;
        event.preventDefault();
        field.current?.focus();
      }}>
        <span className="plus"><Plus className="i" /></span>
        <Line entry={entry} field={field} className="t line" label={hint} placeholder={hint} enter={add}
          pasted={(text) => {
            if (kind !== "task" || text.trim().split(/\n/).length < 2) return false;
            screen.add("task", preset, { pasted: text });
            return true;
          }} />
      </div>
      <Recognised entry={entry} field={field} />
      {entry.problem ? <div className="note w under" role="alert"><TriangleAlert className="i" />{problemText(entry.problem, locale)}</div> : null}
    </>
  );
}
