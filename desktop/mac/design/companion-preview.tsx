import "./environment";
import type { Companion } from "../companion";
import type { PanelSnapshot } from "../host";

// The real page of the panel or floating timer, with a record of what it asked for.
declare global {
  interface Window {
    // Set by a test: what an unloaded page left behind, and that the page is still away.
    previewStyle?: import("../host").PanelStyle;
    away?: { kept: PanelSnapshot | null; failed?: boolean; held: string[]; draft?: string };
    asked: { heights: number[]; calls: string[]; items: Parameters<Companion["popup"]>[0][]; answers: (string | null)[] };
  }
}
window.asked = { heights: [], calls: [], items: [], answers: [] };
const note = (name: string) => () => { window.asked.calls.push(name); };
window.panelStyle = window.parent.previewStyle ?? "calm";
const { away } = window.parent;
window.oliveCompanion = {
  start: async () => ({ kept: away?.kept ?? null, failed: !!away?.failed }),
  hold: async (message) => {
    if (away) away.held = [message];
    return !!away;
  },
  draft: (message) => { if (away) away.draft = message; },
  size: (height) => { window.asked.heights.push(height); },
  close: note("close"), open: note("open"), drag: note("drag"),
  popup: async (items) => { window.asked.items.push(items); return window.asked.answers.shift() ?? null; },
};
void import("../companion-main");
