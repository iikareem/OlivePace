import { useState } from "react";
import { connectProject } from "@/lib/supabase/browser";
import type { Translate } from "@/features/workspace/model";

// The project address and key of someone’s own server.
export function Setup({ t }: { t: Translate }) {
  const [state, show] = useState<"idle" | "checking" | "error">("idle");
  return (
    <>
      <h1>{t("Connect your workspace", "وصّل مساحة شغلك")}</h1>
      <p className="sub">
        {t("Use the project URL and publishable key from your OlivePace Supabase project. Never enter an admin key or password.",
          "استخدم لينك مشروع أوليف بيس على Supabase والمفتاح العام. ما تكتبش كلمة السر أو مفتاح الإدارة.")}
      </p>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        show("checking");
        const ok = await connectProject(String(fields.get("url")).trim().replace(/\/$/, ""),
          String(fields.get("key")).trim()).catch(() => false);
        if (ok) location.reload();
        else show("error");
      }}>
        <fieldset disabled={state === "checking"}>
          <label>
            {t("Project URL", "لينك المشروع")}
            <span className="field"><input name="url" dir="ltr" required type="url" autoComplete="off" autoFocus placeholder="https://….supabase.co" /></span>
          </label>
          <label>
            {t("Publishable key", "المفتاح العام")}
            <span className="field"><input name="key" dir="ltr" required autoComplete="off" spellCheck={false} placeholder="sb_publishable_…" /></span>
          </label>
          {state === "error" ? <p role="alert" className="warn">{t("Check the project details and network connection.", "راجع بيانات المشروع واتصال الإنترنت.")}</p> : null}
          <button className="btn p">{state === "checking" ? t("Checking…", "بنتأكد…") : t("Connect", "وصّل")}</button>
        </fieldset>
      </form>
    </>
  );
}
