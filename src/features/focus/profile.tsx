import { equivalent } from "../workspace/changes";
import { changeTarget, minute } from "./clock";
import { currentTime } from "../sync/clock-source";
import { useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { nameOf, type Profile, type Screen } from "../workspace/model";

export function ProfileEditor({ screen, close }: { screen: Screen; close: () => void }) {
  const { t, locale, data, update } = screen;
  const defaults = data.defaults ?? data.profile;
  const initial = data.clock?.settings ?? data.oneOff ?? data.profile;
  const [draft, set] = useState(initial);

  const [choice, choose] = useState(draft.id);
  const options = [defaults, ...data.profiles];
  const duration =
    data.clock?.phase === "focus" && data.clock.target ? Math.ceil(data.clock.target / minute) : undefined;
  const [scope, scopeChange] = useState(data.clock || data.oneOff ? "session" : "profile");
  const swatch = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const field = swatch.current;
    if (!field) return;
    if (draft.accent) {
      field.value = draft.accent;
      return;
    }
    const canvas = document.createElement("canvas").getContext("2d");
    if (canvas) {
      canvas.fillStyle = getComputedStyle(field).color;
      field.value = canvas.fillStyle;
    }
  }, [choice, scope, draft.accent, screen.palette, screen.theme]);
  const current = scope === "session";
  const [opened] = useState({ options, initial, clockId: data.clock?.id, target: data.clock?.target });
  const stale =
    !equivalent(opened.options, options) ||
    (current &&
      (!equivalent(initial, opened.initial) ||
        opened.clockId !== data.clock?.id ||
        opened.target !== data.clock?.target));
  return (
    <Dialog title={t("Focus preferences", "تفضيلات التركيز")} closeLabel={t("Close", "اقفل")} close={close}>
      <form
        className="op-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (stale) return;
          const fields = new FormData(e.currentTarget);
          const profile: Profile = {
            ...draft,
            duration: Number(fields.get("duration")),
            short: Number(fields.get("short")),
            long: Number(fields.get("long")),
            rounds: Number(fields.get("rounds")),
            activity: String(fields.get("activity")).trim(),
            autoFocus: fields.has("autoFocus"),
            autoBreak: fields.has("autoBreak"),
            title: draft.title.trim(),
          };
          if (current) {
            if (!profile.id || !profile.title) return;
            if (data.clock) {
              const clock =
                duration && profile.duration !== duration
                  ? changeTarget(data.clock, profile.duration, currentTime())
                  : data.clock;
              update({
                clock: { ...clock, activity: profile.activity, settings: { ...profile, mode: clock.mode } },
              });
            } else update({ oneOff: profile });
          } else {
            if (!profile.title) return;
            const item = { ...profile, id: profile.id || crypto.randomUUID() };
            const profiles = data.profiles.filter((p) => p.id !== item.id);
            if (item.id !== "default") profiles.push(item);
            update({
              defaults: item.id === "default" ? item : defaults,
              profiles,
              profile: item,
              oneOff: undefined,
            });
          }
          close();
        }}
      >
        <div className="op-tabs">
          <button type="button" aria-pressed={!current} onClick={() => scopeChange("profile")}>
            {t("Profile", "بروفايل")}
          </button>
          <button
            type="button"
            aria-pressed={current}
            onClick={() => {
              if (!choice) {
                choose(initial.id);
                set(initial);
              }
              scopeChange("session");
            }}
          >
            {data.clock ? t("This session", "الجلسة دي") : t("Next session", "الجلسة الجاية")}
          </button>
        </div>
        <label>
          {t("Activity profile", "بروفايل النشاط")}
          <select
            value={choice}
            onChange={(e) => {
              const id = e.target.value;
              choose(id);
              set(
                options.find((item) => item.id === id) ?? { ...defaults, id: "", title: "", ar: undefined },
              );
            }}
          >
            {options.map((p) => (
              <option value={p.id} key={p.id}>
                {nameOf(p, locale)}
              </option>
            ))}
            {!current && <option value="">{t("+ New profile", "+ بروفايل جديد")}</option>}
          </select>
        </label>
        {choice !== "default" && !current && (
          <label>
            {t("Profile name", "اسم البروفايل")}
            <input
              value={draft.title}
              onChange={(e) => set({ ...draft, title: e.target.value })}
              maxLength={80}
              required
            />
          </label>
        )}
        <div key={choice + scope} className="op-stack">
          <label>
            {t("Activity category", "تصنيف النشاط")}
            <input
              name="activity"
              list="activity-categories"
              defaultValue={draft.activity}
              maxLength={60}
            />
            <datalist id="activity-categories">
              {[...new Set([...options, ...data.history].map((i) => i.activity))]
                .filter(Boolean)
                .map((name) => (
                  <option key={name} value={name} />
                ))}
            </datalist>
          </label>
          <div className="form-grid">
            <label>
              {t("Mode", "الطريقة")}
              <select
                value={current && data.clock ? data.clock.mode : draft.mode}
                disabled={!!data.clock && current}
                onChange={(e) => set({ ...draft, mode: e.target.value as Profile["mode"] })}
              >
                <option value="pomodoro">{t("Pomodoro", "بومودورو")}</option>
                <option value="stopwatch">{t("Stopwatch", "ساعة إيقاف")}</option>
                <option value="flowtime">{t("Flowtime", "تدفّق")}</option>
              </select>
            </label>
            <label>
              {t("Timer style", "شكل المؤقت")}
              <select
                value={draft.style}
                onChange={(e) => set({ ...draft, style: e.target.value as Profile["style"] })}
              >
                <option value="circular">{t("Circular", "دايرة")}</option>
                <option value="digital">{t("Digital", "رقمي")}</option>
                <option value="minimal">{t("Minimal", "بسيط")}</option>
                <option value="bar">{t("Progress bar", "شريط تقدّم")}</option>
              </select>
            </label>
            {(
              [
                ["duration", t("Focus minutes", "دقايق التركيز")],
                ["short", t("Short break", "راحة قصيرة")],
                ["long", t("Long break", "راحة طويلة")],
                ["rounds", t("Rounds", "الجولات")],
              ] as const
            ).map(([key, title]) => (
              <label key={key}>
                {title}
                <input
                  name={key}
                  type="number"
                  required
                  min="1"
                  max={key === "rounds" ? 12 : 1440}
                  defaultValue={
                    key === "duration" && current && duration && choice === initial.id
                      ? duration
                      : draft[key]
                  }
                />
              </label>
            ))}
            <label>
              {t("Background", "الخلفية")}
              <select
                value={draft.background}
                onChange={(e) => set({ ...draft, background: e.target.value as Profile["background"] })}
              >
                <option value="plain">{t("Plain", "سادة")}</option>
                <option value="morning">{t("Olive grove", "شجر الزيتون")}</option>
                <option value="evening">{t("Moonlight", "ضوء القمر")}</option>
              </select>
            </label>
            <label>
              {t("Timer color", "لون المؤقت")}
              <input
                type="color"
                defaultValue={draft.accent || undefined}
                style={{ color: "var(--color-primary)" }}
                ref={(field) => {
                  if (!field) return;
                  if (draft.accent) field.value = draft.accent;
                  else {
                    const canvas = document.createElement("canvas").getContext("2d");
                    if (canvas) {
                      canvas.fillStyle = getComputedStyle(field).color;
                      field.value = canvas.fillStyle;
                    }
                  }
                }
                onChange={(e) => set({ ...draft, accent: e.target.value })}
              />
            </label>
          </div>
          {draft.accent && (
            <button type="button" className="text-action" onClick={() => set({ ...draft, accent: "" })}>
              {t("Use theme color", "استخدم لون التطبيق")}
            </button>
          )}
          <label>
            {t("Ambient sound", "صوت الخلفية")}
            <select
              value={draft.sound}
              onChange={(e) => set({ ...draft, sound: e.target.value as Profile["sound"] })}
            >
              <option value="off">{t("Off", "مقفول")}</option>
              <option value="rain">{t("Soft noise", "صوت هادي")}</option>
              <option value="brown">{t("Brown noise", "ضوضاء بنية")}</option>
            </select>
          </label>
          <label className="inline-check">
            <input type="checkbox" name="autoBreak" defaultChecked={draft.autoBreak} />
            {t("Start breaks automatically", "ابدأ الراحة تلقائي")}
          </label>
          <label className="inline-check">
            <input type="checkbox" name="autoFocus" defaultChecked={draft.autoFocus} />
            {t("Restart focus after breaks", "ابدأ التركيز بعد الراحة")}
          </label>
        </div>
        {stale && (
          <p role="alert">
            {t(
              "The timer or profile changed. Reopen it to review.",
              "المؤقت أو البروفايل اتغيّر. افتحه تاني للمراجعة.",
            )}
          </p>
        )}
        <button className="op-primary" disabled={stale}>
          {t("Apply", "طبّق")}
        </button>
      </form>
    </Dialog>
  );
}
