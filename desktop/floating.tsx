import { createRoot } from "react-dom/client";
import { applyAppearance } from "@/lib/appearance";
import { floatingChannel, type CompanionMessage } from "@/features/focus/native-timer";
import { FloatingFace } from "@/features/focus/floating-face";

const root = createRoot(document.getElementById("root")!);
const channel = new BroadcastChannel(floatingChannel);
const send = (message: CompanionMessage) => channel.postMessage(message);
let previous = "";
channel.onmessage = ({ data }: MessageEvent<CompanionMessage>) => {
  if (data.type !== "snapshot") return;
  const { view, display } = data;
  const appearance = [view.locale, view.theme, view.palette].join("/");
  if (appearance !== previous) {
    applyAppearance(view)?.();
    previous = appearance;
  }
  root.render(
    <FloatingFace view={view} display={display}
      action={(value) => send({ type: "command", revision: view.revision, value })}
      change={(value) => send({ type: "display", display: value })}
      close={() => send({ type: "close" })} />,
  );
};
send({ type: "ready" });
window.addEventListener("pagehide", () => channel.close());
