import { useEffect, useRef, type ReactNode } from "react";
import { useOpenSheet } from "./open";

export function Sheet(p: { title: ReactNode; label?: string; width?: number; close: () => void; dismissible?: boolean; calm?: boolean; footer?: ReactNode; children: ReactNode }) {
  useOpenSheet();
  const { calm } = p;
  const ref = useRef<HTMLDialogElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = ref.current;
    node?.showModal();
    // Not the scrolling part itself, which some engines would focus first.
    // A calm sheet has no first choice, so none of its buttons gets the focus.
    const first = calm ? node : node?.querySelector<HTMLElement>("input,textarea,button:not(:disabled)");
    first?.focus();
    if (first instanceof HTMLTextAreaElement) first.setSelectionRange(first.value.length, first.value.length);
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        node?.querySelector<HTMLButtonElement>("[data-sheet-submit]")?.click();
      }
    };
    node?.addEventListener("keydown", key);
    return () => {
      node?.removeEventListener("keydown", key);
      node?.close();
      previous.current?.focus();
    };
  }, [calm]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      tabIndex={calm ? -1 : undefined}
      aria-label={p.label}
      style={p.width ? { width: p.width } : undefined}
      // A second Escape closes a dialog whatever its cancel event was told.
      onKeyDown={(event) => { if (event.key === "Escape" && p.dismissible === false) event.preventDefault(); }}
      onCancel={(event) => {
        if (p.dismissible === false) event.preventDefault();
        else p.close();
      }}
    >
      <div className="hd1"><div className="ttl">{p.title}</div></div>
      {p.children}
      {p.footer ? <div className="ft">{p.footer}</div> : null}
    </dialog>
  );
}
