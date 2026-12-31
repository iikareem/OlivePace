import { invoke } from "@tauri-apps/api/core";
import type { Companion } from "./companion";

const companion: Companion = {
  start: () => invoke("companion_start"),
  hold: (message) => invoke("companion_hold", { message }),
  draft: (message) => { void invoke("companion_draft", { message }); },
  size: (height) => { void invoke("companion_size", { height }); },
  close: () => { void invoke("companion_close"); },
  open: () => { void invoke("companion_open"); },
  drag: () => { void invoke("companion_drag"); },
  popup: (items) => invoke("companion_popup", { items }),
};

window.oliveCompanion = Object.freeze(companion);
