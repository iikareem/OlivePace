import { Fragment, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Plus, Search } from "lucide-react";
import type { Translate } from "@/features/workspace/model";
import "./picker.css";

export type Choice = {
  id: string;
  label: string;
  detail?: string;
  group?: string;
  icon?: ReactNode;
};
type ListProps = {
  t: Translate;
  label: string;
  choices: Choice[];
  selected: string[];
  choose: (id: string) => void;
  multiple?: boolean;
  create?: (text: string) => void;
  empty?: string;
  close?: () => void;
};
const normalized = (s: string) => s.trim().replace(/\s+/gu, " ").normalize("NFC").toLowerCase();

export function ChoiceList({ t, label, choices, selected, choose, create, multiple, empty, close }: ListProps) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(multiple ? undefined : selected[0]);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const term = normalized(query);
  let addition: Choice | undefined;
  const shown = term ? choices.filter(item =>
    [item.label, item.detail, item.group].some(part => part && normalized(part).includes(term))) : [...choices];
  if (create && term && !shown.some(o => normalized(o.label) === term)) {
    addition = { id: listId + "-create", icon: <Plus size={18} />, label: t("Create", "أنشئ") + " “" + query.trim() + "”" };
    shown.push(addition);
  }
  const active = Math.max(0, shown.findIndex(item => item.id === cursor));
  const activeId = shown[active] && listId + "-" + active;
  const pick = (item: Choice) => {
    if (item === addition) create?.(query.trim());
    else if (multiple || !selected.includes(item.id)) choose(item.id);
    if (multiple) search.current?.focus({ preventScroll: true });
    else close?.();
  };
  useLayoutEffect(() => {
    const box = list.current;
    const row = activeId && document.getElementById(activeId);
    if (!row || !box) return;
    // A popover can still be hidden during the child's first layout effect.
    const reveal = () => {
      const bounds = box.getBoundingClientRect();
      const rect = row.getBoundingClientRect();
      if (active === 0) box.scrollTop = 0;
      else if (rect.top < bounds.top) box.scrollTop += rect.top - bounds.top;
      else if (rect.bottom > bounds.bottom) box.scrollTop += rect.bottom - bounds.bottom;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(box);
    return () => observer.disconnect();
  }, [active, activeId, query]);

  return (
    <div className="choice-search">
      <div className="search-line">
        <Search size={17} aria-hidden="true" />
        <input
          ref={search}
          role="combobox"
          aria-label={t("Search ", "دوّر في ") + label}
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeId}
          dir="auto"
          autoComplete="off"
          maxLength={create ? 60 : 180}
          value={query}
          placeholder={t("Search…", "دوّر…")}
          onChange={e => { setQuery(e.target.value); setCursor(undefined); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape" && (close || query)) {
              e.preventDefault();
              e.stopPropagation();
              if (close) close();
              else { setQuery(""); setCursor(undefined); }
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setCursor(shown[(active + step + shown.length) % shown.length]?.id);
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (shown[active]) pick(shown[active]);
            }
          }}
        />
      </div>
      <div ref={list} id={listId} className="choice-list" role="listbox" aria-label={label}
        aria-multiselectable={multiple || undefined}>
        {shown.map((item, index) => {
          const checked = selected.includes(item.id);
          return (
            <Fragment key={item.id}>
              {item.group && item.group !== shown[index - 1]?.group && (
                <div className="choice-group" role="presentation"><bdi>{item.group}</bdi></div>
              )}
              <div
                id={listId + "-" + index}
                role="option"
                aria-selected={checked}
                data-value={item.id}
                data-active={active === index}
                className="choice-row"
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(item)}
              >
                {item.icon}
                <span className="choice-copy">
                  {item.group && <span className="sr-only">{item.group} · </span>}
                  <bdi>{item.label}</bdi>
                  {item.detail && <small dir="auto">{item.detail}</small>}
                </span>
                {(checked || multiple) && <span className="option-check">{checked && <Check size={15} />}</span>}
              </div>
            </Fragment>
          );
        })}
      </div>
      {!shown.length && <p className="no-matches" role="status">
        {!term && empty ? empty : t("No matches", "مفيش نتائج")}
      </p>}
    </div>
  );
}

type PickerProps = Omit<ListProps, "multiple" | "selected" | "close"> & {
  name: string;
  value: string;
  placeholder?: string;
  className?: string;
  showLabel?: boolean;
  disabled?: boolean;
};

// Render inside the owning dialog so its focus trap and native Escape handling still work.
// The popover's top layer keeps it out of clipping containers and small dashboard widgets.
export function Picker({ name, value, placeholder, className, showLabel, disabled, ...props }: PickerProps) {
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const selected = props.choices.find(item => item.id === value);
  const close = () => {
    setOpen(false);
    anchor.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const button = anchor.current;
    const popup = panel.current;
    if (!open || !button || !popup) return;
    const viewport = window.visualViewport;
    function place() {
      if (!button || !popup) return;
      const r = button.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? innerHeight);
      const left = viewport?.offsetLeft ?? 0;
      const width = Math.min(Math.max(310, r.width), (viewport?.width ?? innerWidth) - 24);
      const right = left + (viewport?.width ?? innerWidth);
      const below = bottom - r.bottom - 18;
      const above = r.top - top - 18;
      const room = Math.max(above, below);
      const detached = room < 195 || r.bottom < top || r.top > bottom;
      const upward = !detached && below < 290 && above > below;
      const x = button.matches(":dir(rtl)") ? r.right - width : r.left;
      Object.assign(popup.style, {
        width: width + "px",
        left: Math.max(left + 12, Math.min(x, right - width - 12)) + "px",
        top: (detached ? top + 12 : upward ? r.top - 6 : r.bottom + 6) + "px",
        transform: upward ? "translateY(-100%)" : "none",
        maxHeight: Math.min(430, detached ? bottom - top - 24 : upward ? above : below) + "px",
      });
    }
    const outside = (e: Event) => {
      if (e.target instanceof Node && !button.contains(e.target) && !popup.contains(e.target)) setOpen(false);
    };
    popup.showPopover?.();
    place();
    popup.querySelector("input")?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      popup.hidePopover?.();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [open]);
  return (
    <div className={"op-picker " + (className ?? "")} data-picker={name}>
      <span id={id + "-label"} className={showLabel ? "field-label" : "sr-only"}>{props.label}</span>
      <input type="hidden" name={name} value={value} />
      <button type="button" disabled={disabled} ref={anchor} className="picker-trigger"
        aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? id : undefined}
        aria-labelledby={id + "-label " + id + "-value"}
        onClick={() => setOpen(!open)}
        onKeyDown={e => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); }
          if (open && e.key === "Escape") { e.preventDefault(); close(); }
        }}>
        {selected?.icon}
        <bdi id={id + "-value"}>{selected?.label ?? placeholder}</bdi>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="picker-popup" id={id} ref={panel} role="dialog" aria-label={props.label} popover="manual">
          <ChoiceList {...props} selected={[value]} close={close} />
        </div>
      )}
    </div>
  );
}
