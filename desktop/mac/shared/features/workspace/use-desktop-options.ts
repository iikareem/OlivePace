import { useState } from "react";
import type { DesktopOptions } from "@/lib/desktop";
import type { Locale } from "@/lib/preferences";
import { configure, options, shortcutsUnavailable } from "../../../shortcut";

// Every change is tried at once. What the Mac refuses is not kept.
export function useDesktopOptions(locale: Locale) {
  const [current, set] = useState(options);
  const [status, report] = useState<"ready" | "busy" | "error">(() => shortcutsUnavailable() ? "error" : "ready");
  return {
    current, status,
    change: async (patch: Partial<DesktopOptions>) => {
      report("busy");
      try {
        await configure(locale, { ...options(), ...patch });
        report("ready");
        return true;
      } catch {
        report("error");
        return false;
      } finally {
        set(options());
      }
    },
  };
}

// The keys of a new shortcut, "" to clear it, or nothing while they are not one yet.
export function recordKeys(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">) {
  if (event.key === "Backspace" || event.key === "Delete") return "";
  const modifiers = [event.ctrlKey && "Control", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Command"].filter(Boolean);
  const letter = /^(?:Key|Digit)([A-Z0-9])$/.exec(event.code)?.[1];
  return letter && modifiers.length >= 2 ? [...modifiers, letter].join("+") : undefined;
}
