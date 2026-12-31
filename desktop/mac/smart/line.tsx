import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { CategoryChoice } from "./choices";
import type { EntryState } from "./use-entry";

// One text field that marks the words it understood and opens the categories at "#".
export function Line({ entry, field, label, placeholder, anchor, className, enter, pasted, readOnly }: {
  entry: EntryState;
  field: RefObject<HTMLInputElement | null>;
  label: string;
  placeholder: string;
  anchor?: () => Element | null;
  className: string;
  enter: () => void;
  pasted: (text: string) => boolean;
  readOnly?: boolean;
}) {
  const { text, parsed, values, locale, data, now } = entry;
  const mirror = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const before = caret === null ? "" : text.slice(0, caret);
  const token = /(?:^|\s)#([\p{L}\p{N}_-]*)$/u.exec(before)?.[1];
  const categories = token !== undefined && /^(?:\s|$)/.test(text.slice(before.length)) && closed !== before
    && (entry.kind === "task" || entry.kind === "session") && !entry.ignored.includes("category");
  const follow = () => {
    if (mirror.current && field.current) mirror.current.scrollLeft = field.current.scrollLeft;
  };
  useLayoutEffect(follow);
  const place = () => setCaret(field.current?.selectionStart ?? null);

  const fill = (name: string | null) => {
    const hash = before.length - token!.length - 1;
    const rest = text.slice(before.length).trimStart();
    const start = text.slice(0, hash) + (name === null ? "" : `#${name} `);
    entry.write(start + rest);
    setCaret(start.length);
    requestAnimationFrame(() => field.current?.setSelectionRange(start.length, start.length));
  };
  const marks = parsed.spans.map((span, index) => (
    <span key={span.from}>{text.slice(index ? parsed.spans[index - 1]!.to : 0, span.from)}<mark>{text.slice(span.from, span.to)}</mark></span>
  ));
  const direction = text ? "auto" : undefined;
  return (
    <div className={className}>
      <div ref={mirror} className="mir" aria-hidden="true" dir={direction}>{marks}{text.slice(parsed.spans.at(-1)?.to ?? 0)}</div>
      <input
        ref={field}
        dir={direction}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        maxLength={1000}
        readOnly={readOnly}
        value={text}
        onChange={(event) => { entry.write(event.target.value); setCaret(event.target.selectionStart); setClosed(null); }}
        onSelect={place}
        onFocus={place}
        onBlur={() => setCaret(null)}
        onScroll={follow}
        onPaste={(event) => { if (pasted(event.clipboardData.getData("text"))) event.preventDefault(); }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && !event.metaKey) {
            event.preventDefault();
            enter();
          } else if (event.key === "Tab" && !event.shiftKey && entry.guess && !entry.lines) {
            event.preventDefault();
            entry.choose({ category: { id: entry.guess.id } });
          } else if (event.key === "Backspace" && entry.lines) entry.clearLines();
        }}
      />
      {categories ? (
        <CategoryChoice
          locale={locale}
          data={data}
          now={now}
          field={field}
          typed={token}
          anchor={() => anchor?.() ?? field.current}
          close={() => setClosed(before)}
          value={values.category && "id" in values.category ? values.category.id : undefined}
          onChange={(id) => {
            const { name } = data.categories!.find((category) => category.id === id)!;
            // Only a single word can stay in the text as "#name".
            if (/^[\p{L}\p{N}_-]+$/u.test(name)) return fill(name);
            fill(null);
            entry.choose({ category: { id } });
          }}
          create={(name) => fill(name)}
        />
      ) : null}
    </div>
  );
}
