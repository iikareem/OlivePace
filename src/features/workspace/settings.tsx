import { Appearance } from "./appearance";
import { useFormVersion } from "./use-draft";
import { type ReactNode, useState } from "react";
import { ArrowDown, ArrowUp, Bell, Check, SlidersHorizontal } from "lucide-react";
import { ProfileEditor } from "../focus/profile";
import { reorder } from "../planning/planning";
import { nameOf, type Data, type Screen, type Widget } from "./model";

export const defaultLayout: Widget[] = ["timer", "daily", "tasks", "habits", "goals"].map((id) => ({
  id: id as Widget["id"],
  hidden: id === "goals",
  large: false,
}));

export function LayoutOptions({ screen }: { screen: Screen }) {
  const { data, t, update } = screen;
  const [size, choose] = useState<"phone" | "desktop">(() =>
    window.matchMedia("(max-width: 800px)").matches ? "phone" : "desktop",
  );
  const names = {
    timer: t("Timer", "المؤقت"),
    daily: t("Daily focus", "التركيز اليومي"),
    tasks: t("Tasks", "المهام"),
    habits: t("Habits", "العادات"),
    goals: t("Goals", "الأهداف"),
  };
  const widgets = data.layouts?.[size] ?? defaultLayout;
  const save = (items?: Widget[]) => update({ layouts: { ...data.layouts, [size]: items } });
  return (
    <section className="op-panel">
      <h2>{t("Today layout", "ترتيب النهارده")}</h2>
      <div className="op-tabs my-4">
        <button aria-pressed={size === "desktop"} onClick={() => choose("desktop")}>
          {t("Desktop", "الكمبيوتر")}
        </button>
        <button aria-pressed={size === "phone"} onClick={() => choose("phone")}>
          {t("Phone", "الموبايل")}
        </button>
      </div>
      {widgets.map((w, i) => (
        <div key={w.id} className="list-line widget-line">
          <label className="inline-check item-copy">
            <input
              type="checkbox"
              checked={!w.hidden}
              disabled={!w.hidden && widgets.filter((k) => !k.hidden).length === 1}
              onChange={() =>
                save(widgets.map((item) => (item === w ? { ...w, hidden: !w.hidden } : item)))
              }
            />
            {names[w.id]}
          </label>
          <button
            className="text-action"
            aria-pressed={w.large}
            onClick={() => save(widgets.map((item) => (item === w ? { ...w, large: !w.large } : item)))}
          >
            {size === "phone"
              ? w.large
                ? t("Compact", "مصغّر")
                : t("Full", "كامل")
              : w.large
                ? t("Wide", "واسع")
                : t("Half", "نص")}
          </button>
          <button
            className="icon-button"
            disabled={!i}
            aria-label={t("Move up ", "طلّع ") + names[w.id]}
            onClick={() => save(reorder(widgets, w.id, -1))}
          >
            <ArrowUp size={16} />
          </button>
          <button
            className="icon-button"
            disabled={i === widgets.length - 1}
            aria-label={t("Move down ", "نزّل ") + names[w.id]}
            onClick={() => save(reorder(widgets, w.id, 1))}
          >
            <ArrowDown size={16} />
          </button>
        </div>
      ))}
      <button className="text-action" onClick={() => save()}>
        {t("Restore default layout", "رجّع الترتيب الأساسي")}
      </button>
    </section>
  );
}

export function Preferences({ screen }: { screen: Screen }) {
  const { data, update, t, locale } = screen;
  const [edit, setEdit] = useState(false);
  const [denied, setDenied] = useState(false);
  const [saved, setSaved] = useState(false);
  const draft = useFormVersion([data.daily, data.home, data.rewards, data.shortcuts], t);
  return (
    <section className="op-panel">
      <h2>{t("Preferences", "التفضيلات")}</h2>
      <form
        className="op-form"
        key={draft.key}
        onChange={() => {
          draft.begin();
          setSaved(false);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.stale) return;
          const form = new FormData(e.currentTarget);
          update({
            daily: Number(form.get("daily")),
            home: form.get("home") as Data["home"],
            rewards: form.get("rewards") as Data["rewards"],
            shortcuts: form.has("shortcuts"),
          });
          draft.reset();
          setSaved(true);
        }}
      >
        <label>
          {t("Daily focus target in minutes (0 to hide)", "هدف التركيز اليومي بالدقيقة (٠ للإخفاء)")}
          <input type="number" name="daily" min={0} max={1440} required defaultValue={data.daily} />
        </label>
        <label>
          {t("Home screen", "الشاشة الرئيسية")}
          <select name="home" defaultValue={data.home}>
            <option value="today">{t("Today", "النهارده")}</option>
            <option value="focus">{t("Focus", "التركيز")}</option>
          </select>
        </label>
        <label>
          {t("Rewards", "المكافآت")}
          <select name="rewards" defaultValue={data.rewards}>
            <option value="off">{t("Off", "مقفول")}</option>
            <option value="minimal">{t("Minimal", "بسيطة")}</option>
            <option value="full">{t("Full", "كاملة")}</option>
          </select>
        </label>
        <label className="inline-check">
          <input type="checkbox" name="shortcuts" defaultChecked={data.shortcuts} />
          {t("Keyboard shortcuts", "اختصارات الكيبورد")}
        </label>
        <p className="subtle">
          <bdi dir="ltr">Alt + P</bdi> {t("Start, pause or resume", "ابدأ أو وقّف مؤقتًا أو كمّل")} ·{" "}
          <bdi dir="ltr">Alt + F</bdi> {t("Focus", "التركيز")}
        </p>
        <div className="op-actions">
          {draft.conflict}
          <button className="op-primary" disabled={draft.stale}>
            {t("Save preferences", "احفظ التفضيلات")}
          </button>
          {saved && (
            <span role="status" className="op-row subtle">
              <Check size={16} />
              {t("Applied", "اتطبّقت")}
            </span>
          )}
        </div>
      </form>
      <div className="op-actions mt-4">
        <button className="op-secondary" onClick={() => setEdit(true)}>
          <SlidersHorizontal size={16} />
          {t("Focus profile", "بروفايل التركيز")} · {nameOf(data.profile, locale)}
        </button>
        <button
          className="op-secondary"
          aria-pressed={data.notifications}
          onClick={async () => {
            if (data.notifications) {
              update({ notifications: false });
              return;
            }
            const ok =
              "Notification" in window &&
              (await Notification.requestPermission().catch(() => "denied")) === "granted";
            setDenied(!ok);
            if (ok) update({ notifications: true });
          }}
        >
          <Bell size={16} />
          {data.notifications
            ? t("Mute timer alerts", "اقفل تنبيهات المؤقت")
            : t("Enable timer alerts", "فعّل تنبيهات المؤقت")}
        </button>
      </div>
      <p className="subtle mt-3">
        {t(
          "Alerts apply to this device while the app is open.",
          "التنبيهات للجهاز ده طول ما التطبيق مفتوح.",
        )}
      </p>
      {denied && (
        <p className="subtle" role="status">
          {t(
            "Notifications are unavailable. Your timer still works.",
            "التنبيهات مش متاحة. المؤقت لسه شغال.",
          )}
        </p>
      )}
      {edit && <ProfileEditor screen={screen} close={() => setEdit(false)} />}
    </section>
  );
}

export function SettingsPage({ screen, children }: { screen: Screen; children: ReactNode }) {
  return (
    <div className="today-grid items-start">
      <div className="op-stack">
        <Appearance screen={screen} />
        <Preferences screen={screen} />
      </div>
      <div className="op-stack">
        <LayoutOptions screen={screen} />
      </div>
      {children}
    </div>
  );
}
