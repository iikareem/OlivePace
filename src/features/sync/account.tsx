"use client";

import { useEffect, useRef, useState } from "react";
import { LogOut, RefreshCw } from "lucide-react";
import { browserClient } from "@/lib/supabase/browser";
import { desktopHost, navigate } from "@/lib/desktop";
import { localPreferences } from "@/lib/appearance";
import type { Preferences } from "@/lib/preferences";
import { Workspace } from "../workspace/workspace";
import { download, encodeBackup } from "../data/backup";
import { nameOf, type Data, type Translate } from "../workspace/model";
import { AccountSync, type View } from "./controller";
import { cachedAccount, forgetAccount, loadCache } from "./cache";
import { Dialog } from "@/components/ui/dialog";
import { equivalent } from "../workspace/changes";
import { categoryName } from "../planning/categories";
import { canReplaceWorkspace } from "@/lib/update-safety";
import { bindUpdateGuard } from "./web-updates";
import { UpdateNotice } from "./update-ui";

function Summary({ data, other, t }: { data: Data; other: Data; t: Translate }) {
  const task = data.tasks.find((task) => task.id === data.clock?.taskId);
  const categories = new Map(other.categories?.map(c => [c.id, c]));
  const tasks = new Map(other.tasks.map(row => [row.id, row]));
  const changed = data.categories?.filter((c, i) =>
    c.id !== other.categories?.[i]?.id || !equivalent(categories.get(c.id), c)
  ) ?? [];
  const moved = data.tasks.filter((row, i) =>
    row.id !== other.tasks[i]?.id || !equivalent(tasks.get(row.id), row)
  );
  return (
    <div className="subtle">
      <p>
        {data.history.length} {t("sessions", "جلسات")} · {data.tasks.length} {t("tasks", "مهام")} ·{" "}
        {data.habits.length} {t("habits", "عادات")} ·{" "}
        {data.categories?.filter((c) => c.status !== "removed").length ?? 0} {t("categories", "تصنيفات")}
      </p>
      {data.clock && (
        <p>
          {t("Timer", "المؤقت")} · {data.clock.mode} ·{" "}
          {task ? nameOf(task, data.language ?? "en") : t("Unassigned", "بدون مهمة")}
        </p>
      )}
      {!!(changed.length || moved.length) && (
        <details>
          <summary>{t("Compare Plan changes", "قارن التغييرات في الخطة")}</summary>
          <ol className="op-stack">
            {changed.map(c => <li key={c.id}>
              <bdi>{c.name}</bdi>
              {c.status === "archived" && t(" (archived)", " (في الأرشيف)")}
              {c.status === "removed" && t(" (removed)", " (اتمسح)")}
              {c.description && <> · <bdi>{c.description}</bdi></>}
            </li>)}
            {moved.map(row => <li key={row.id}>
              <bdi>{nameOf(row, data.language ?? "en")}</bdi> ·{" "}
              <bdi>{categoryName(data, row) || t("Uncategorized", "من غير تصنيف")}</bdi>
              {row.done && t(" (done)", " (خلصت)")}
              {row.removed ? t(" (removed)", " (اتمسحت)") : row.archived && t(" (archived)", " (في الأرشيف)")}
            </li>)}
          </ol>
        </details>
      )}
    </div>
  );
}

export function Account({ owner, preferences }: { owner?: string; preferences: Preferences }) {
  const [view, setView] = useState<View>({ status: "loading", pending: false });
  const [confirm, setConfirm] = useState<"signout" | "delete" | null>(null);
  const [sharedDraft, setSharedDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(false);
  const [clearFailure, setClearFailure] = useState(false);
  const sync = useRef<AccountSync | null>(null);
  const uid = useRef(owner);
  useEffect(() => {
    const idle = () => canReplaceWorkspace(view, busy || !!confirm) && !!sync.current?.canUpdate();
    const desktop = desktopHost();
    if (desktop) return desktop.onQuit(async () => {
      await sync.current?.flush();
      return idle();
    });
    return bindUpdateGuard(() => idle() || (
      !owner && view.status === "expired" && !view.pending && !view.data && !busy
    ));
  }, [view, busy, confirm, owner]);

  useEffect(() => {
    let disposed = false;
    const connect = async () => {
      if (!owner && navigator.onLine) {
        setView({ status: "expired", pending: false });
        return;
      }
      const id = owner ?? (await cachedAccount());
      if (disposed) return;
      if (!id) {
        setView({ status: "expired", pending: false });
        return;
      }
      uid.current = id;
      sync.current = new AccountSync(id, setView);
      await sync.current.start(!!owner);
    };
    void connect().catch(() => {
      if (!disposed) setView({ status: "error", pending: false });
    });
    const reconnect = () => {
      if (!owner && !uid.current) navigate("/today");
    };
    window.addEventListener("online", reconnect);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      disposed = true;
      void sync.current?.stop();
      sync.current = null;
      window.removeEventListener("online", reconnect);
      window.removeEventListener("pageshow", restore);
    };
  }, [owner]);

  const t: Translate = (en, ar) => ((view.data?.language ?? preferences.locale) === "en" ? en : ar);
  const labels = {
    loading: t("Opening your workspace…", "بنفتح مساحتك…"),
    syncing: t("Syncing…", "بنزامن دلوقتي…"),
    synced: t("Synced", "تمّت المزامنة"),
    offline: view.pending
      ? t("Offline. Changes are waiting to sync.", "من غير إنترنت. مستنيين نزامن التغييرات.")
      : t("Offline", "من غير إنترنت"),
    storage: t(
      "Couldn’t save on this device. Keep this tab open or download a backup.",
      "ماقدرناش نحفظ على الجهاز ده. سيب الصفحة مفتوحة أو نزّل نسخة احتياطية.",
    ),
    expired: t("Sign in again to reconnect.", "سجّل دخولك تاني عشان نرجع الاتصال."),
    error: t("Couldn’t sync.", "المزامنة ما تمّتش."),
    migration: t(
      "The server needs the category update before this version can sync. Pending edits stay on this device.",
      "السيرفر محتاج تحديث التصنيفات قبل المزامنة. التعديلات المستنية هتفضل على الجهاز ده.",
    ),
    invalid: t(
      "This change is invalid. Your previous version was kept.",
      "التعديل ده فيه مشكلة. احتفظنا بالنسخة اللي فاتت.",
    ),
    rejected: t(
      "The server rejected this draft. Download it or correct it before syncing again.",
      "السيرفر ماقبلش التغييرات. نزّل نسخة أو عدّلها قبل ما تزامن تاني.",
    ),
    conflict: t("Another device changed your workspace.", "جهاز تاني عدّل بياناتك."),
  };
  const retry = () => (sync.current ? void sync.current.retry() : location.reload());
  const status = (
    <div className="op-actions sync-info">
      <span role="status" className="subtle">
        {labels[view.status]}
      </span>
      <UpdateNotice t={t} />
      {view.status === "expired" ? (
        <a href={desktopHost() ? "/index.html" : "/sign-in"}>{t("Sign in", "سجّل دخولك")}</a>
      ) : (
        ["error", "storage", "offline", "rejected", "migration"].includes(view.status) && (
          <button className="text-action" onClick={retry}>
            <RefreshCw size={16} />
            {t("Retry", "جرّب تاني")}
          </button>
        )
      )}
      {view.status === "rejected" && view.data && (
        <button
          className="text-action"
          onClick={() => download("olivepace-draft.json", encodeBackup(view.data!))}
        >
          {t("Download draft", "نزّل نسخة")}
        </button>
      )}
    </div>
  );
  if (clearFailure)
    return (
      <main className="p-8" role="alert">
        {t(
          "Your account is closed on this device. Clear this site’s storage before sharing the device.",
          "حسابك اتقفل على الجهاز ده. امسح بيانات الموقع قبل ما تدي الجهاز لحد.",
        )}
      </main>
    );
  if (!view.data || view.status === "expired") return <main className="workspace p-8">{status}</main>;
  const local = view.data;
  const remote = view.remote?.record;
  const exit = async (confirmation: FormDataEntryValue | null) => {
    if (!uid.current || !confirm || busy) return;
    setBusy(true);
    setFailure(false);
    try {
      const pending = await loadCache(uid.current)
        .then((cache) => !!cache?.queue.length)
        .catch(() => true);
      if (pending && ((!sharedDraft && !view.pending) || confirm === "delete")) {
        setSharedDraft(true);
        setBusy(false);
        return;
      }
      const client = browserClient();
      if (confirm === "delete") {
        const { data, error } = await client.rpc("olive_delete_account", {
          p_owner: uid.current,
          p_confirmation: confirmation,
        });
        if (error || data !== true) throw new Error();
      }
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error && confirm !== "delete") throw error;
      await sync.current?.stop(true);
      try {
        await forgetAccount(uid.current);
      } catch {
        setClearFailure(true);
        return;
      }
      navigate("/sign-in");
    } catch {
      setBusy(false);
      setFailure(true);
    }
  };
  const actions = (
    <section className="op-panel">
      <h2>{t("Account", "الحساب")}</h2>
      <div className="op-actions mt-4">
        <button className="op-secondary" onClick={() => setConfirm("signout")}>
          <LogOut size={17} />
          {t("Sign out", "خروج")}
        </button>
        <button
          className="text-action danger"
          disabled={view.status !== "synced" || view.pending}
          onClick={() => setConfirm("delete")}
        >
          {t("Delete account", "امسح الحساب")}
        </button>
      </div>
    </section>
  );
  return (
    <div className="workspace">
      <Workspace
        preferences={owner ? preferences : localPreferences()}
        data={local}
        device={view.device!}
        autoUpdates={["synced", "offline", "storage", "error"].includes(view.status)}
        status={status}
        accountActions={actions}
        onChange={(patch, replace) => sync.current?.update(patch, replace)}
      />
      {confirm && (
        <Dialog
          title={confirm === "delete" ? t("Delete account", "امسح الحساب") : t("Sign out", "تسجيل الخروج")}
          dismissible={!busy}
          close={() => {
            if (!busy) {
              setConfirm(null);
              setSharedDraft(false);
              setFailure(false);
            }
          }}
          closeLabel={t("Cancel", "إلغاء")}
        >
          <form
            className="op-form"
            onSubmit={(event) => {
              event.preventDefault();
              void exit(new FormData(event.currentTarget).get("confirmation"));
            }}
          >
            {confirm === "delete" ? (
              <label>
                {t(
                  "This permanently deletes your account and records. Type OlivePace to confirm.",
                  "ده هيمسح حسابك وبياناتك نهائي. اكتب OlivePace للتأكيد.",
                )}
                <input required name="confirmation" pattern="OlivePace" autoComplete="off" dir="ltr" />
              </label>
            ) : (
              <p>
                {view.pending || sharedDraft
                  ? t(
                      "Unsent edits across all tabs on this device will be lost. Sign out anyway?",
                      "أي تعديلات من كل التبويبات على الجهاز ده لسه ماتبعتتش هتضيع. تخرج برضه؟",
                    )
                  : t(
                      "Sign out and clear account data, including unsent edits in other tabs?",
                      "تخرج وتمسح بيانات الجهاز ده بما فيها أي تعديلات لسه ماتبعتتش من تبويبات تانية؟",
                    )}
              </p>
            )}
            {sharedDraft && confirm === "delete" && (
              <p role="alert">
                {t(
                  "Sync pending changes in all open tabs before deletion.",
                  "زامن التغييرات في كل التبويبات المفتوحة قبل مسح الحساب.",
                )}
              </p>
            )}
            {failure && (
              <p role="alert">
                {t(
                  "Couldn’t finish. Check your connection and retry.",
                  "ماكملتش. راجع الإنترنت وحاول تاني.",
                )}
              </p>
            )}
            <button
              className="op-secondary danger"
              disabled={busy || (confirm === "delete" && view.pending)}
            >
              {t("Confirm", "أكّد")}
            </button>
          </form>
        </Dialog>
      )}
      {remote && (
        <Dialog
          title={labels.conflict}
          dismissible={false}
          close={() => {}}
          closeLabel={t("Choose a version", "اختار نسخة")}
        >
          <p className="my-4">
            {t(
              "Both drafts are preserved until you choose. Download either before replacing it.",
              "النسختين موجودين لحد ما تختار. نزّل اللي محتاجه قبل الاستبدال.",
            )}
          </p>
          {(["local", "server"] as const).map((choice) => {
            const data = choice === "local" ? local : remote;
            return (
              <section className="op-panel mb-3" key={choice}>
                <h2>{choice === "local" ? t("This device", "الجهاز ده") : t("Server", "السيرفر")}</h2>
                <Summary data={data} other={choice === "local" ? remote : local} t={t} />
                <div className="op-actions">
                  <button
                    className="text-action"
                    onClick={() => download("olivepace-" + choice + ".json", encodeBackup(data))}
                  >
                    {t("Download", "نزّل")}
                  </button>
                  <button className="op-secondary" onClick={() => sync.current?.resolve(choice)}>
                    {t("Use this version", "استخدم النسخة دي")}
                  </button>
                </div>
              </section>
            );
          })}
        </Dialog>
      )}
    </div>
  );
}
