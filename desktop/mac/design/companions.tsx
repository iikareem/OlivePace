import type { ReactNode } from "react";
import { timerView, windowSizes, type Display } from "@/features/focus/companion-window";
import type { Data } from "@/features/workspace/model";
import type { Locale, Theme } from "@/lib/preferences";
import type { PanelStyle } from "../host";
import { Floating } from "../floating";
import { Panel, type Today } from "../panel";
import { panelDay } from "../panels/day";
import { panelTasks } from "../panel-host";
import { liveLook } from "../scenes/scenes";
import { defaultToggle } from "../shortcut";
import { withState } from "./states";

const none = () => undefined;
type Look = { locale: Locale; theme: Theme };

function At({ x, y, w, h, children }: { x: number; y: number; w?: number; h?: number; children: ReactNode }) {
  return <div className="pane" style={{ position: "absolute", left: x, top: y, width: w, height: h }}>{children}</div>;
}

export function PanelFor({ data, now, look, message, state, style = "calm" }: { style?: PanelStyle; data: Data; now: number; look: Look; message?: string; state?: "signedOut" | "starting" }) {
  const today: Today = {
    type: "today", scene: liveLook(data, now).scene, day: panelDay(data, now, look.locale), tasks: panelTasks(data, now, look.locale), selected: data.selected, shortcut: defaultToggle,
    record: { tasks: data.tasks, categories: data.categories, weekLocale: data.weekLocale },
  };
  return (
    <Panel style={style} view={state ? null : timerView(data, now, { ...look, palette: "classic" })} today={today} added={message} signedOut={state === "signedOut"}
      locale={look.locale} act={none} add={none} open={none} />
  );
}

function Floats({ data, now, look, at }: { data: Data; now: number; look: Look; at: Record<Display, [number, number]> }) {
  const view = timerView(data, now, { ...look, palette: "classic" });
  return (Object.keys(windowSizes) as Display[]).map((display) => (
    <At key={display} x={at[display][0]} y={at[display][1]} w={windowSizes[display].width} h={windowSizes[display].height}>
      <Floating view={view} display={display} act={none} change={none} />
    </At>
  ));
}

// The panels and floating timers where the design image has them, over the same picture.
export function MenubarBoard({ data, now, look }: { data: Data; now: number; look: Look }) {
  const part = { now, look };
  return (
    <div className="desk">
      <At x={46} y={92}><PanelFor {...part} data={data} /></At>
      <At x={434} y={92}><PanelFor {...part} data={withState(data, ["idle"])} /></At>
      <At x={822} y={92}><PanelFor {...part} data={withState(data, ["finished"])} /></At>
      <Floats {...part} data={data} at={{ minimal: [46, 512], compact: [262, 512], expanded: [572, 512] }} />
    </div>
  );
}

// One state in every size.
export function CompanionBoard({ data, now, look, state }: { data: Data; now: number; look: Look; state: string }) {
  const special = state === "signedout" ? "signedOut" : state === "starting" ? "starting" : undefined;
  return (
    <div className="desk">
      <At x={46} y={60}><PanelFor data={data} now={now} look={look} state={special} message={state === "added" ? "Added: Call the printer" : undefined} /></At>
      <Floats data={data} now={now} look={look} at={{ minimal: [434, 60], compact: [434, 160], expanded: [434, 300] }} />
    </div>
  );
}
