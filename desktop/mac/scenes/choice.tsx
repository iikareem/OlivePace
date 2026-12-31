import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Locale } from "@/lib/preferences";
import { Pill } from "../smart/choices";
import { useReadyPick } from "./paint";
import { ScenePicker } from "./picker";
import { sceneName, type SceneId } from "./scenes";

export function SceneChoice(p: {
  locale: Locale; t: (en: string, ar: string) => string;
  scene: SceneId; follow: boolean; previewFailed?: boolean;
  onPreview?: (id: SceneId | null) => void; onPick: (id: SceneId) => void;
  onFollow: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [host, setHost] = useState<Element | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const name = p.t("Background", "الخلفية");
  const close = () => { p.onPreview?.(null); setOpen(false); setFailed(false); };
  useLayoutEffect(() => {
    if (!open) return;
    const picker = document.getElementById("picker");
    const field = button.current;
    if (!picker || !field) return;
    const place = () => {
      const box = field.getBoundingClientRect();
      const size = picker.getBoundingClientRect();
      const below = box.bottom + 6;
      const top = below + size.height <= innerHeight - 8 ? below : Math.max(8, box.top - size.height - 6);
      const rtl = getComputedStyle(field).direction === "rtl";
      const left = Math.min(Math.max(8, rtl ? box.left : box.right - size.width), innerWidth - size.width - 8);
      picker.style.top = `${top}px`;
      picker.style.left = `${left}px`;
      picker.style.right = "auto";
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  const pick = useReadyPick(open, (id) => { p.onPick(id); close(); }, () => setFailed(true));
  return (
    <span className="scene-choice">
      <button ref={button} type="button" className="pu" aria-label={name} aria-expanded={open} aria-controls="picker"
        onClick={(event) => {
          if (open) close();
          else {
            setHost(event.currentTarget.closest("dialog, .form") ?? document.body);
            setOpen(true);
          }
        }}>
        <Pill>{sceneName(p.scene, p.locale)}</Pill>
      </button>
      {open && host ? createPortal(
        <ScenePicker open locale={p.locale} t={p.t} selected={p.scene} follow={p.follow} failed={failed || !!p.previewFailed} float
          onPreview={(id) => p.onPreview?.(id)} onPick={pick} onFollow={p.onFollow} onClose={close} />,
        host,
      ) : null}
    </span>
  );
}
