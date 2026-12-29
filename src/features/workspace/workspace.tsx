"use client";

import Image from "next/image";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import {
  CalendarDays,
  ChartNoAxesColumn,
  CheckCheck,
  ChevronRight,
  Ellipsis,
  FlaskConical,
  Leaf,
  Settings,
  Sun,
  Target,
  Timer as TimerIcon,
} from "lucide-react";
import { PreferencesBar } from "../sign-in/preferences-bar";
import { defaultPalette, type Preferences } from "@/lib/preferences";
import { applyAppearance } from "@/lib/appearance";
import { digits, readClock } from "../focus/clock";
import { SettingsPage } from "./settings";
import { useFloating } from "../focus/floating";
import { FocusEffects } from "../focus/effects";
import { Timer } from "../focus/timer";
import { Plan, Capture } from "../planning/plan";
import { History } from "../focus/history";
import { TaskList } from "../planning/tasks";
import { recurring } from "../planning/planning";
import { migrateCategories } from "../planning/categories";
import { localDay } from "./model";
import { Habits, Goals } from "../progress/trackers";
import { Garden } from "../garden/garden";
import { Reports } from "../reports/reports";
import { Today, usePhoneLayout } from "./today";
import { pages, type Data, type Page, type Screen } from "./model";
import { currentTime } from "../sync/clock-source";
import { DataTools } from "../data/data-tools";
import "./workspace.css";

const icons = {
  today: Sun,
  focus: TimerIcon,
  plan: CalendarDays,
  habits: CheckCheck,
  goals: Target,
  insights: ChartNoAxesColumn,
  garden: Leaf,
  settings: Settings,
};

function locationPage(home: Page) {
  return pages.find((key) => key === location.hash.slice(1)) ?? home;
}

type WorkspaceProps = {
  device: string;
  data: Data;
  preferences: Preferences;
  preview?: boolean;
  autoUpdates?: boolean;
  onChange: (patch: Partial<Data>, replace?: boolean) => void;
  status?: ReactNode;
  accountActions?: ReactNode;
};

export function Workspace({
  device,
  preferences,
  preview = false,
  autoUpdates = true,
  data,
  onChange,
  status,
  accountActions,
}: WorkspaceProps) {
  const [now, setNow] = useState(currentTime);
  const [page, setPage] = useState<Page>(() => locationPage(data.home));
  const [more, setMore] = useState(false);
  const locale = data.language ?? preferences.locale;
  const theme = data.theme ?? preferences.theme;
  const palette = data.palette ?? preferences.palette ?? defaultPalette;
  const t = (en: string, ar: string) => (locale === "en" ? en : ar);
  const day = localDay(now);
  const home = data.home;
  const running = data.clock?.since != null;
  const phone = usePhoneLayout();
  const hiddenTimer = data.layouts?.[phone ? "phone" : "desktop"]?.some(
    (w) => w.id === "timer" && w.hidden,
  );
  useLayoutEffect(() => applyAppearance({ locale, theme, palette }), [locale, theme, palette]);

  useEffect(() => {
    if (!autoUpdates) return;
    // Existing clients may still send text labels. Adopt them once using
    // the same durable, owner-scoped queue and revision as the rest of the edit.
    const upgraded = migrateCategories(data, currentTime());
    const tasks = recurring(upgraded.tasks, day);
    const patch: Partial<Data> = {};
    if (upgraded.categories !== data.categories) patch.categories = upgraded.categories;
    if (upgraded.history !== data.history) patch.history = upgraded.history;
    if (upgraded.clock !== data.clock) patch.clock = upgraded.clock;
    if (tasks !== data.tasks) patch.tasks = tasks;
    if (!data.zone) patch.zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!data.weekLocale) patch.weekLocale = locale;
    if (!data.theme) patch.theme = theme;
    if (!data.palette) patch.palette = palette;
    if (!data.language) patch.language = locale;
    if (data.notifications && !data.alertDevice) patch.alertDevice = device;
    if (Object.keys(patch).length) onChange(patch);
  }, [
    autoUpdates,
    data,
    day,
    palette,
    device,
    locale,
    theme,
    onChange,
  ]);

  useEffect(() => {
    const tick = () => setNow(currentTime());
    const change = () => {
      setPage(locationPage(home));
      setMore(false);
      window.scrollTo(0, 0);
      document.getElementById("page-title")?.focus({ preventScroll: true });
    };
    const id = setInterval(tick, running ? 350 : 10_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("hashchange", change);
    return () => {
      clearInterval(id);
      window.removeEventListener("hashchange", change);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running, home]);

  useEffect(() => {
    if (!more) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest(".more-menu,.bottom-bar"))
        setMore(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMore(false);
      document.querySelector<HTMLButtonElement>(".bottom-bar button")?.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [more]);

  const update = (patch: Partial<Data>) => {
    setNow(currentTime());
    onChange(patch);
  };
  const go = (next: Page) => {
    setMore(false);
    location.hash = next;
  };
  const context = { device, data, update, now, t, go, locale, theme, palette };
  const floating = useFloating(context, setNow);
  const screen: Screen = { ...context, floatTimer: floating.open, detached: floating.detached };
  const titles = {
    today: t("Today", "النهارده"),
    focus: t("Focus", "التركيز"),
    plan: t("Plan", "الخطة"),
    habits: t("Habits", "العادات"),
    goals: t("Goals", "الأهداف"),
    insights: t("Insights", "التقارير"),
    garden: t("Garden", "الجنينة"),
    settings: t("Settings", "الإعدادات"),
  };
  const navItem = (key: Page) => {
    const Icon = icons[key];
    return (
      <a
        href={"#" + key}
        key={key}
        onClick={() => setMore(false)}
        aria-current={key === page ? "page" : undefined}
      >
        <Icon size={19} />
        {titles[key]}
      </a>
    );
  };
  const current = data.clock ? readClock(data.clock, now) : null;
  return (
    <div className="workspace">
      <FocusEffects screen={screen} />
      {floating.content}
      <title>{titles[page] + " · OlivePace"}</title>
      <aside className="sidebar">
        <div className="op-logo" dir="ltr">
          <Image src="/olivepace.svg" alt="" width={32} height={32} />
          OlivePace
        </div>
        <nav aria-label={t("Main navigation", "القائمة الرئيسية")}>{pages.slice(0, 6).map(navItem)}</nav>
        <nav className="mt-auto" aria-label={t("Preferences", "التفضيلات")}>
          {data.rewards !== "off" && navItem("garden")}
          {navItem("settings")}
        </nav>
        {preview && (
          <div className="preview-label">
            <FlaskConical size={17} />
            {t("Local preview", "معاينة محلية")}
          </div>
        )}
      </aside>
      <main className="workspace-main">
        <div className="workspace-content">
          <header className="workspace-head">
            <div>
              <p className="subtle">
                {new Date(now).toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" })}
              </p>
              <h1 id="page-title" tabIndex={-1}>
                {titles[page]}
              </h1>
            </div>
            <PreferencesBar
              locale={locale}
              theme={theme}
              onLanguageChange={(language) => update({ language })}
              onThemeChange={(theme) => update({ theme })}
            />
          </header>
          {status}
          {current && page !== "focus" && (page !== "today" || hiddenTimer) && (
            <a className="active-strip" href="#focus">
              <TimerIcon size={17} />
              {t("Current timer", "المؤقت الحالي")}{" "}
              <bdi dir="ltr">{digits(current.remaining ?? current.elapsed, current.remaining !== null)}</bdi>
              <ChevronRight size={16} />
            </a>
          )}
          {page === "today" && <Today screen={screen} phone={phone} />}
          {page === "focus" && (
            <div className="focus-page">
              <Timer screen={screen} large />
              <Capture screen={screen} />
              <TaskList screen={screen} queue />
              <History screen={screen} />
            </div>
          )}
          {page === "plan" && <Plan screen={screen} />}
          {page === "habits" && <Habits screen={screen} />}
          {page === "goals" && <Goals screen={screen} />}
          {page === "insights" && <Reports screen={screen} />}
          {page === "garden" && data.rewards !== "off" && <Garden screen={screen} />}
          {(page === "settings" || (page === "garden" && data.rewards === "off")) && (
            <SettingsPage screen={screen}>
              <DataTools screen={screen} replace={(record) => onChange(record, true)} />
              {accountActions}
            </SettingsPage>
          )}
          {preview && (
            <p className="mobile-only preview-label">
              <FlaskConical size={16} />
              {t("Local preview · Sample data", "معاينة محلية · بيانات تجريبية")}
            </p>
          )}
        </div>
      </main>
      {more && (
        <nav className="more-menu mobile-only" id="more-links" aria-label={t("More", "المزيد")}>
          {pages
            .slice(3)
            .filter((k) => k !== "garden" || data.rewards !== "off")
            .map(navItem)}
        </nav>
      )}
      <nav className="bottom-bar mobile-only" aria-label={t("Main navigation", "القائمة الرئيسية")}>
        {pages.slice(0, 3).map(navItem)}
        <button
          aria-controls={more ? "more-links" : undefined}
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <Ellipsis size={19} />
          {t("More", "المزيد")}
        </button>
      </nav>
    </div>
  );
}
