import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Account } from "@/features/sync/account";
import { SignIn } from "@/features/sign-in/sign-in";
import { PreferencesBar } from "@/features/sign-in/preferences-bar";
import { applyAppearance, localPreferences } from "@/lib/appearance";
import { configureDesktop, desktopHost } from "@/lib/desktop";
import { browserClient, connectProject, publicConfig } from "./client";

const initial = localPreferences();
const root = createRoot(document.getElementById("root")!);
const t = (en: string, ar: string) => initial.locale === "en" ? en : ar;

function Setup() {
  const [prefs, set] = useState(initial);
  const [state, show] = useState<"idle" | "checking" | "error">("idle");
  const copy = (en: string, ar: string) => prefs.locale === "en" ? en : ar;
  const change = (next: typeof initial) => {
    applyAppearance(next)?.();
    set(next);
  };
  return (
    <main className="workspace shell">
      <header className="op-row justify-between">
        <strong lang="en">OlivePace</strong>
        <PreferencesBar locale={prefs.locale} theme={prefs.theme}
          onLanguageChange={(locale) => change({ ...prefs, locale })}
          onThemeChange={(theme) => change({ ...prefs, theme })} />
      </header>
      <section className="op-panel mt-8">
        <h1>{copy("Connect your workspace", "وصّل مساحة شغلك")}</h1>
        <p className="subtle mt-3">
          {copy("Use the project URL and publishable key from your OlivePace Supabase project. Never enter an admin key or password.",
            "استخدم لينك مشروع أوليف بيس على Supabase والمفتاح العام. ما تكتبش كلمة السر أو مفتاح الإدارة.")}
        </p>
        <form className="op-form" onSubmit={async (event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          show("checking");
          const ok = await connectProject(String(fields.get("url")).trim().replace(/\/$/, ""),
            String(fields.get("key")).trim()).catch(() => false);
          if (ok) location.reload();
          else show("error");
        }}>
          <label>
            {copy("Project URL", "لينك المشروع")}
            <input name="url" dir="ltr" required type="url" autoComplete="off" placeholder="https://….supabase.co" />
          </label>
          <label>
            {copy("Publishable key", "المفتاح العام")}
            <input name="key" dir="ltr" required autoComplete="off" spellCheck={false} placeholder="sb_publishable_…" />
          </label>
          {state === "error" && <p role="alert">{copy("Check the project details and network connection.",
            "راجع بيانات المشروع واتصال الإنترنت.")}</p>}
          <button className="op-primary" disabled={state === "checking"}>
            {state === "checking" ? copy("Checking…", "بنتأكد…") : copy("Connect", "وصّل")}
          </button>
        </form>
      </section>
    </main>
  );
}

async function start() {
  if (!desktopHost()) throw new Error("Native host unavailable");
  await configureDesktop(initial.locale).catch(() => {
    // A shortcut being in use must not lock the account out of the app.
    window.dispatchEvent(new Event("olivepace:desktop-settings-error"));
  });
  if (!publicConfig()) return root.render(<Setup />);
  if (!navigator.onLine) return root.render(<Account preferences={initial} />);
  const { data, error } = await browserClient().auth.getUser();
  if (error && (!error.status || error.status >= 500) && error.name !== "AuthSessionMissingError") throw error;
  if (!data.user?.email_confirmed_at)
    return root.render(<SignIn initialPreferences={initial} connected callbackFailed={false} />);
  root.render(<Account owner={data.user.id} preferences={initial} />);
}

void start().catch(() => root.render(
  <main className="workspace shell">
    <p role="alert">{t("Couldn’t verify this account. Check your connection and unlock your system key store.",
      "مقدرناش نتأكد من الحساب. راجع اتصالك وافتح مخزن مفاتيح النظام.")}</p>
    <button className="op-primary" onClick={() => location.reload()}>{t("Retry", "جرّب تاني")}</button>
  </main>,
));
