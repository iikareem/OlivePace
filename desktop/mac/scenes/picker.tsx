import { useEffectEvent, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Switch } from "../parts/switch";
import { sceneIds, sceneName, scenes, type SceneId } from "./scenes";

const grove = sceneIds.filter((id) => scenes[id].family !== "places");
const places = sceneIds.filter((id) => scenes[id].family === "places");

export function ScenePicker(p: {
  open: boolean; locale: string; t: (en: string, ar: string) => string;
  selected: SceneId; follow: boolean; failed: boolean; float?: boolean;
  onPreview: (id: SceneId | null) => void; onPick: (id: SceneId) => void;
  onFollow: (on: boolean) => void; onClose: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const hover = useRef(0);
  const pointerTile = useRef<SceneId | null | undefined>(undefined);
  const keyboard = useRef(false);
  const cancelHover = () => {
    window.clearTimeout(hover.current);
    pointerTile.current = undefined;
  };
  const preview = useEffectEvent((id: SceneId | null) => p.onPreview(id));
  const dismiss = useEffectEvent(() => p.onClose());
  const arabic = p.locale === "ar-EG";
  useLayoutEffect(() => {
    if (!p.open) return;
    keyboard.current = false;
    root.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
    const point = (target: EventTarget | null) => {
      const tile = target instanceof Element && root.current?.contains(target) ? target.closest<HTMLElement>(".tileBtn") : null;
      const id = tile?.dataset.id as SceneId | undefined ?? null;
      if (pointerTile.current === id) return;
      cancelHover();
      keyboard.current = false;
      pointerTile.current = id;
      hover.current = window.setTimeout(() => preview(id), 200);
    };
    const move = (event: PointerEvent) => point(event.target);
    const leave = (event: PointerEvent) => { if (!event.relatedTarget) point(null); };
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node) && !(event.target as HTMLElement | null)?.closest("[aria-controls=picker]")) dismiss();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerout", leave);
    document.addEventListener("pointerdown", close);
    return () => {
      cancelHover();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("pointerdown", close);
    };
  }, [p.open]);
  if (!p.open) return null;
  const tiles = [...grove, ...places];
  const move = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      p.onClose();
      return;
    }
    if (event.key === "Tab") { cancelHover(); keyboard.current = true; }
    const tile = (event.target as HTMLElement).closest<HTMLElement>(".tileBtn");
    if (!tile) return;
    if (event.key === "Enter") {
      event.preventDefault();
      cancelHover();
      p.onPick(tile.dataset.id as SceneId);
      return;
    }
    const step = { ArrowRight: arabic ? -1 : 1, ArrowLeft: arabic ? 1 : -1, ArrowDown: 4, ArrowUp: -4 }[event.key];
    if (!step) return;
    event.preventDefault();
    cancelHover();
    keyboard.current = true;
    const next = tiles[Math.max(0, Math.min(tiles.length - 1, tiles.indexOf(tile.dataset.id as SceneId) + step))]!;
    if (tile.dataset.id === next) p.onPreview(next);
    root.current?.querySelector<HTMLElement>(`[data-id="${next}"]`)?.focus();
  };
  const group = (title: string, ids: SceneId[]) => (
    <>
      <h2>{title}</h2>
      <div className="grid">
        {ids.map((id) => (
          <button key={id} type="button" className="tileBtn" data-id={id} aria-pressed={id === p.selected}
            onClick={() => { cancelHover(); p.onPick(id); }}>
            <span className="swatch" style={scenes[id].small ? { backgroundImage: `url("${scenes[id].small}")` } : undefined} />
            {sceneName(id, p.locale)}
          </button>
        ))}
      </div>
    </>
  );
  return (
    <section id="picker" ref={root} className={p.float ? "float" : undefined} aria-label={p.t("Background", "الخلفية")} onKeyDown={move}
      onFocus={(event) => { if (keyboard.current) p.onPreview((event.target.dataset.id as SceneId | undefined) ?? null); }}
      onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && (event.relatedTarget as HTMLElement).getAttribute("aria-controls") !== "picker") p.onClose(); }}>
      {group(p.t("Olive grove", "شجر الزيتون"), grove)}
      {group(p.t("Places", "أماكن"), places)}
      <div className="day">
        <label>
          <Switch label={p.t("Follow the time of day", "حسب وقت اليوم")} on={p.follow} onChange={p.onFollow} />
          <span>{p.t("Follow the time of day", "حسب وقت اليوم")}</span>
        </label>
        {p.failed ? <div role="status">{p.t("This picture could not be opened.", "الصورة دي ما فتحتش.")}</div> : null}
      </div>
    </section>
  );
}
