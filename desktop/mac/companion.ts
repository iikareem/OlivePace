import type { PanelSnapshot } from "./host";

// What the menu bar panel and the floating timer may ask of the app. Everything else
// they do goes to the page over the channel.
export type Companion = {
  // What an unloaded page left for the panel to draw, and whether a held action was not done.
  start: () => Promise<{ kept: PanelSnapshot | null; failed: boolean }>;
  // Keeps an action for the page that is loading. False when the page is there to be told.
  hold: (message: string) => Promise<boolean>;
  draft: (message: string) => void;
  size: (height: number) => void;
  close: () => void;
  open: () => void;
  drag: () => void;
  popup: (items: { id: string; label: string; enabled?: boolean; checked?: boolean; separator?: boolean }[]) => Promise<string | null>;
};

declare global {
  interface Window {
    oliveCompanion?: Companion;
    // Set when the panel was opened by "Add from anywhere".
    panelAdd?: boolean;
    panelStyle?: import("./host").PanelStyle;
  }
}
