import { useLayoutEffect, useRef, type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";

// The marks of a chart are one stop for Tab. The arrow keys walk from mark to mark:
// each has its place in data-at, "across" and "down" are how far an arrow moves.
export function Marks(p: { label: string; className?: string; style?: CSSProperties; across: number; down: number; rtl?: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const all = () => [...root.current!.querySelectorAll<HTMLButtonElement>("button[data-at]:not(:disabled)")];
  const place = (mark: HTMLElement) => Number(mark.dataset.at);
  const last = useRef<string>(undefined);
  useLayoutEffect(() => {
    const marks = all();
    const stop = marks.find((mark) => mark.dataset.at === last.current) ?? marks.find((mark) => mark.ariaPressed === "true") ?? marks[0];
    marks.forEach((mark) => { mark.tabIndex = mark === stop ? 0 : -1; });
  });
  const keys = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || !(event.target instanceof HTMLElement) || !event.target.dataset.at) return;
    const by = {
      ArrowRight: p.rtl ? -p.across : p.across, ArrowLeft: p.rtl ? p.across : -p.across, ArrowDown: p.down, ArrowUp: -p.down, Home: -Infinity, End: Infinity,
    }[event.key];
    if (!by) return;
    event.preventDefault();
    const marks = all().sort((a, b) => place(a) - place(b));
    const wanted = place(event.target) + by;
    const next = by > 0 ? marks.find((mark) => place(mark) >= wanted) ?? marks.at(-1) : marks.findLast((mark) => place(mark) <= wanted) ?? marks[0];
    next?.focus();
  };
  const focus = (event: FocusEvent<HTMLElement>) => {
    if (!event.target.dataset.at) return;
    last.current = event.target.dataset.at;
    all().forEach((mark) => { mark.tabIndex = mark === event.target ? 0 : -1; });
  };
  return <div ref={root} role="group" aria-label={p.label} className={p.className} style={p.style} onKeyDown={keys} onFocus={focus}>{p.children}</div>;
}
