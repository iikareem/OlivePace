import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { desktopHost } from "@/lib/desktop";
import { useNativeTimer } from "./native-timer";
import { applyAppearance } from "@/lib/appearance";
import type { Screen } from "../workspace/model";
import { currentTime } from "../sync/clock-source";
import { FloatingFace, positionPanel } from "./floating-face";
import { timerCommand, timerView, windowSizes, type Display, type TimerCommand } from "./companion-window";

type Pip = { requestWindow: (size: { width: number; height: number }) => Promise<Window> };
const modeKey = "olivepace:floating:v1";
function savedDisplay(): Display | undefined {
  try {
    const value = localStorage.getItem(modeKey);
    if (value === "expanded" || value === "minimal" || value === "compact") return value;
  } catch { /* Storage is optional. */ }
}

function copyStyles(doc: Document) {
  doc.title = "OlivePace";
  for (const sheet of document.styleSheets) {
    try {
      const style = doc.createElement("style");
      style.textContent = Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");
      doc.head.append(style);
    } catch {
      if (!sheet.href || new URL(sheet.href).origin !== location.origin) continue;
      const link = doc.createElement("link");
      link.rel = "stylesheet";
      link.href = sheet.href;
      doc.head.append(link);
    }
  }
}

function drag(event: PointerEvent<HTMLButtonElement>) {
  if (event.button !== 0) return;
  const handle = event.currentTarget;
  const panel = handle.closest<HTMLElement>(".float-panel")!;
  const x = event.clientX - panel.offsetLeft;
  const y = event.clientY - panel.offsetTop;
  handle.setPointerCapture(event.pointerId);
  handle.onpointermove = (e) => positionPanel(panel, e.clientX - x, e.clientY - y);
  handle.onlostpointercapture = () => { handle.onpointermove = null; };
}

export function useFloating(screen: Omit<Screen, "floatTimer" | "detached">, refresh: (now: number) => void) {
  const { data, locale, theme, palette, now, update } = screen;
  const [legacyDisplay] = useState(savedDisplay);
  const display = data.floatingDisplay ?? legacyDisplay ?? "compact";
  const [host, setHost] = useState<Window | "panel" | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const alive = useRef(false);
  const pip = host === "panel" ? null : host;

  useLayoutEffect(() => {
    const { width, height } = windowSizes[display];
    try { pip?.resizeTo(width, height); } catch { /* Some browsers only allow manual resizing. */ }
    // A change from another device must never open or focus a closed timer.
    void desktopHost()?.openTimer(display, true).catch(() => {});
  }, [display, pip]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useLayoutEffect(() => {
    if (!pip || pip.closed) return;
    applyAppearance({ locale, theme, palette }, pip.document);
  }, [pip, locale, theme, palette]);
  useEffect(() => {
    if (!pip) return;
    const closed = () => setHost((current) => current === pip ? null : current);
    pip.addEventListener("pagehide", closed);
    return () => {
      pip.removeEventListener("pagehide", closed);
      if (!pip.closed) pip.close();
    };
  }, [pip]);
  useEffect(() => {
    if (!pip || data.clock?.since == null) return;
    // The visible PiP document can keep repainting while the opener is throttled.
    const id = pip.setInterval(() => { if (document.hidden) refresh(currentTime()); }, 350);
    return () => pip.clearInterval(id);
  }, [pip, data.clock?.since, refresh]);

  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return;
    const fit = () => positionPanel(node, node.offsetLeft, node.offsetTop);
    positionPanel(node, document.dir === "rtl" ? 16 : innerWidth - node.offsetWidth - 16,
      innerHeight - node.offsetHeight - (innerWidth <= 800 ? 88 : 24));
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [host]);

  const open = async () => {
    if (pending.current) return;
    if (host) {
      if (pip) pip.focus();
      else panel.current?.querySelector("select")?.focus();
      return;
    }
    // Migrate a previous local choice only when the owner uses this timer.
    if (!data.floatingDisplay && legacyDisplay) update({ floatingDisplay: legacyDisplay });
    const desktop = desktopHost();
    if (desktop && window.BroadcastChannel) {
      pending.current = true;
      try { await desktop.openTimer(display); }
      catch { if (alive.current) setHost("panel"); }
      finally { pending.current = false; }
      return;
    }
    const api = (window as Window & { documentPictureInPicture?: Pip }).documentPictureInPicture;
    if (!api) return setHost("panel");
    pending.current = true;
    let child: Window | undefined;
    try {
      child = await api.requestWindow(windowSizes[display]);
      if (!alive.current || child.closed) return child.close();
      copyStyles(child.document);
      setHost(child);
    } catch {
      child?.close();
      if (alive.current) setHost("panel");
    } finally {
      pending.current = false;
    }
  };
  const change = (value: Display) => {
    if (value !== data.floatingDisplay) update({ floatingDisplay: value });
  };
  const view = timerView(data, now, { locale, theme, palette });
  useNativeTimer(screen, view, display, open, change);
  const action = (value: TimerCommand) => {
    const patch = timerCommand(data, view.revision, value, currentTime());
    if (patch) update(patch);
  };
  const face = host && <FloatingFace view={view} display={display} change={change} action={action}
    close={() => setHost(null)} drag={pip ? undefined : drag} />;
  return {
    open,
    detached: !!pip,
    content: pip && !pip.closed ? createPortal(face, pip.document.body) : host === "panel"
      ? <div ref={panel} className="float-panel" style={windowSizes[display]}>{face}</div> : null,
  };
}
