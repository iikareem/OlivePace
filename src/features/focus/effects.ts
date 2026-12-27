import { currentTime } from "../sync/clock-source";
import { useEffect, useEffectEvent } from "react";
import { type Screen } from "../workspace/model";
import { pauseClock, readClock, resumeClock, totalTime } from "./clock";
import { autoAdvance, startFocus } from "./actions";

export function useFocusEffects({ data, update, t, go, now: renderTime }: Screen) {
  const { clock, shortcuts } = data;
  const sound = clock?.phase === "focus" ? (clock.settings ?? data.profile).sound : "off";
  const due =
    clock && clock.since !== null && clock.target !== null
      ? clock.since + clock.target - totalTime(clock.intervals)
      : null;
  const onBoundary = useEffectEvent((time: number) => {
    if (!clock || !readClock(clock, currentTime()).reached) return;
    const now = currentTime();
    if (now - time > 2000) return;
    if (data.notifications && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("OlivePace", {
          body:
            clock.phase === "focus"
              ? t("Focus time is up.", "وقت التركيز خلص.")
              : t("Break is over.", "الراحة خلصت."),
          tag: clock.id,
        });
      } catch {
        /* Some mobile browsers require push support. */
      }
    }
    const changes = autoAdvance(data, now);
    if (changes && !document.hidden) update(changes);
  });

  useEffect(() => {
    if (due === null || due < currentTime()) return;
    const id = window.setTimeout(() => onBoundary(due), Math.max(0, due - currentTime()) + 25);
    return () => clearTimeout(id);
  }, [due]);

  const hotkey = useEffectEvent((event: KeyboardEvent) => {
    if (
      !event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.repeat ||
      document.querySelector("dialog[open]") ||
      (event.target instanceof Element &&
        event.target.closest("input,textarea,select,[contenteditable=true]"))
    )
      return;
    if (event.code === "KeyF") {
      event.preventDefault();
      go("focus");
    }
    if (event.code !== "KeyP") return;
    event.preventDefault();
    const now = currentTime();
    if (!clock) update(startFocus(data, data.selected, now));
    else if (!readClock(clock, now).reached)
      update({ clock: clock.since === null ? resumeClock(clock, now) : pauseClock(clock, now) });
  });
  useEffect(() => {
    if (!shortcuts) return;
    const handle = (e: KeyboardEvent) => hotkey(e);
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [shortcuts]);

  const playing = !!clock && readClock(clock, renderTime).running;
  useEffect(() => {
    if (!playing || sound === "off" || !window.AudioContext) return;
    const audio = new AudioContext();
    const buffer = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate);
    const samples = buffer.getChannelData(0);
    let previous = 0;
    for (let i = 0; i < samples.length; i++) {
      const noise = Math.random() * 2 - 1;
      previous = (previous + 0.02 * noise) / 1.02;
      samples[i] = sound === "brown" ? previous * 0.5 : noise * 0.045;
    }
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(audio.destination);
    source.start();
    const resume = () => {
      if (audio.state === "suspended") void audio.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", resume);
    return () => {
      window.removeEventListener("pointerdown", resume);
      source.stop();
      void audio.close();
    };
  }, [playing, sound]);
}
export function FocusEffects({ screen }: { screen: Screen }) {
  useFocusEffects(screen);
  return null;
}
