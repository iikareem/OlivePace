import { useState } from "react";
import { useFormVersion } from "@/features/workspace/use-draft";
import type { Translate } from "@/features/workspace/model";
import { useDraft } from "../sheets/open";

// Text that turns into a field when it gets the focus. Return or leaving it applies the
// text, Esc gives up. What does not make sense goes back to the last good value.
export function useEditField<T>({ t, value, read, wrong, save }: {
  t: Translate;
  value: T;
  read: (text: string) => T | undefined;
  wrong: string;
  save: (value: T) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  useDraft(typed !== null);
  const [failed, setFailed] = useState(false);
  const form = useFormVersion([value], t);
  const leave = () => {
    form.reset();
    setTyped(null);
  };
  const apply = () => {
    if (typed === null || form.stale) return;
    const next = read(typed.trim());
    setFailed(next === undefined);
    if (next !== undefined && next !== value) save(next);
    leave();
  };
  return {
    typed,
    // Its button loads the latest value, so the typed one goes.
    message: form.stale ? <div onClick={(event) => { if (event.target instanceof HTMLButtonElement) setTyped(null); }}>{form.conflict}</div> : failed ? wrong : null,
    begin: () => {
      if (typed !== null) return;
      form.begin();
      setTyped(String(value));
      setFailed(false);
    },
    type: (text: string) => {
      form.begin();
      setTyped(text);
      setFailed(false);
    },
    apply, leave,
  };
}

export function EditField({ field, label, shown, empty, plain, digits, list, most }: {
  field: ReturnType<typeof useEditField<never>>;
  label: string;
  shown: string;
  empty?: string;
  plain?: boolean;
  digits?: boolean;
  list?: string;
  most: number;
}) {
  const text = field.typed ?? shown;
  return (
    <span className={`edit${plain ? " sub" : " pu num"}`} data-value={text || empty}>
      <input
        aria-label={label}
        dir={digits ? undefined : "auto"}
        inputMode={digits ? "numeric" : undefined}
        list={list}
        maxLength={most}
        placeholder={empty}
        spellCheck={false}
        value={text}
        onFocus={(event) => {
          const input = event.currentTarget;
          field.begin();
          requestAnimationFrame(() => { if (document.activeElement === input) input.select(); });
        }}
        onChange={(event) => field.type(event.target.value)}
        onBlur={field.apply}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") field.apply();
          else if (event.key === "Escape" && field.typed !== null) {
            event.stopPropagation();
            field.leave();
          }
        }}
      />
    </span>
  );
}
