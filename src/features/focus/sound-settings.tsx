import { useState, useSyncExternalStore } from "react";
import { Bell, Volume2 } from "lucide-react";
import type { Screen } from "../workspace/model";
import { allowNotifications } from "./alerts";
import {
  audible, observeSound, playSound, quiet, setVolume, soundIds, soundReady, unlockSound,
  type Sound, type SoundPreferences,
} from "./sounds";

const names: Record<Sound, [string, string]> = {
  zen: ["Zen Bell", "جرس هادي"],
  chime: ["Soft Chime", "رنّة خفيفة"],
  crystal: ["Crystal", "كريستال"],
  wood: ["Wooden Block", "خبطة خشب"],
  alarm: ["Classic Alarm", "منبّه كلاسيكي"],
  digital: ["Digital Beep", "صفّارة رقمية"],
  silent: ["Silent", "من غير صوت"],
};

export function SoundSettings({ screen }: { screen: Screen }) {
  const { data, device, t, update } = screen;
  const prefs = data.audio ?? quiet;
  const [denied, setDenied] = useState(false);
  const [restricted, setRestricted] = useState(false);
  const ready = useSyncExternalStore(observeSound, soundReady, () => false);
  const phases = {
    focus: t("Focus complete", "نهاية التركيز"),
    short: t("Short break complete", "نهاية الراحة القصيرة"),
    long: t("Long break complete", "نهاية الراحة الطويلة"),
  };
  const local = data.alertDevice === device;
  const save = (patch: Partial<SoundPreferences>) => {
    const audio = { ...prefs, ...patch };
    setVolume(audio);
    if (audible(audio)) void unlockSound(audio);
    update({ audio, alertDevice: data.alertDevice ?? device });
  };

  return (
    <section className="op-panel sound-settings">
      <h2>{t("Sounds & notifications", "الأصوات والتنبيهات")}</h2>
      <div className="op-form">
        {(Object.keys(phases) as (keyof typeof phases)[]).map((phase) => (
          <div className="cue-row" key={phase}>
            <label>
              {phases[phase]}
              <select name={"cue-" + phase} value={prefs[phase]}
                onChange={(event) => save({ [phase]: event.target.value })}>
                {soundIds.map((id) => <option key={id} value={id}>{t(...names[id])}</option>)}
              </select>
            </label>
            <button className="op-secondary" disabled={!audible(prefs) || prefs[phase] === "silent"}
              aria-label={t("Preview sound", "جرّب الصوت") + " · " + phases[phase]}
              onClick={async () => {
                const ok = await unlockSound(prefs);
                setRestricted(!ok);
                if (ok) playSound(prefs[phase]);
              }}>
              <Volume2 size={18} />
            </button>
          </div>
        ))}
        <label>
          {t("Volume", "مستوى الصوت")} · {prefs.volume}%
          <input type="range" name="volume" min="0" max="100" value={prefs.volume}
            onChange={(event) => save({ volume: event.target.valueAsNumber })} />
        </label>
        <div className="op-actions">
          <label className="inline-check">
            <input type="checkbox" name="ticking" checked={prefs.ticking}
              onChange={(event) => save({ ticking: event.target.checked })} />
            {t("Ticking", "دقّات الثواني")}
          </label>
          <label className="inline-check">
            <input type="checkbox" name="muted" checked={prefs.muted}
              onChange={(event) => save({ muted: event.target.checked })} />
            {t("Mute all sounds", "اكتم كل الأصوات")}
          </label>
        </div>
        {restricted && !ready && (
          <p role="status" className="subtle">
            {t("Audio is blocked. Allow sound and try Preview again.", "الصوت مقفول. اسمح بالصوت وجرّب تاني.")}
          </p>
        )}
        <h3>{t("Alerting device", "جهاز التنبيهات")}</h3>
        <p className="subtle">
          {local ? t("Selected on this device.", "الجهاز ده هو المختار.")
            : data.alertDevice ? t("Another device is selected.", "فيه جهاز تاني مختار.")
            : t("No device selected.", "لسّه ما اخترتش جهاز.")}
          {" "}{t("A change applies from the next phase.", "التغيير بيبدأ من المرحلة الجاية.")}
        </p>
        <div className="op-actions">
          {!local && (
            <button className="op-secondary" onClick={() => {
              if (audible(prefs)) void unlockSound(prefs);
              update({ alertDevice: device });
            }}>
              {t("Use this device", "استخدم الجهاز ده")}
            </button>
          )}
          <button className="op-secondary" aria-pressed={data.notifications}
            onClick={async () => {
              if (data.notifications) {
                update({ notifications: false });
                return;
              }
              const ok = await allowNotifications();
              setDenied(!ok);
              if (ok) update({ notifications: true, alertDevice: device });
            }}>
            <Bell size={16} />
            {data.notifications ? t("Mute timer alerts", "اقفل تنبيهات المؤقت")
              : t("Enable timer alerts", "فعّل تنبيهات المؤقت")}
          </button>
        </div>
        {denied && (
          <p className="subtle" role="status">
            {t("Notifications are unavailable. Your timer still works.", "التنبيهات مش متاحة. المؤقت لسه شغال.")}
          </p>
        )}
        <p className="subtle">
          {t("Notifications are optional. Interact once to enable audio. Sleeping or closed apps can miss alerts.",
            "التنبيهات اختيارية. اضغط مرة لتفعيل الصوت. ممكن يفوتك التنبيه لو التطبيق اتوقف أو اتقفل.")}
        </p>
      </div>
    </section>
  );
}
