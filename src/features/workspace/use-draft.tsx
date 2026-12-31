import { useState } from "react";
import type { Translate } from "./model";
import { equivalent, mergeDraft } from "./changes";

export function useDraft<T extends { id: string }>(original: T, rows: T[], t: Translate) {
  const latest = rows.find((row) => row.id === original.id);
  const [existing] = useState(!!latest);
  const [stale, setStale] = useState(false);
  function merge(draft: T, together?: readonly (keyof T)[]) {
    const saved = existing ? mergeDraft(original, draft, latest, together) : latest ? null : draft;
    if (!saved) setStale(true);
    return saved;
  }
  function canRemove() {
    if (equivalent(latest, original)) return true;
    setStale(true);
    return false;
  }
  const conflict = stale && (
    <p role="alert">
      {t(
        "This item changed on another device. Copy your edits and reopen it to review the latest version.",
        "العنصر ده اتعدّل على جهاز تاني. انسخ تعديلاتك وافتحه من جديد عشان تراجع آخر نسخة.",
      )}
    </p>
  );
  return { existing, merge, canRemove, conflict };
}

export function useFormVersion(values: unknown[], t: Translate) {
  const version = JSON.stringify(values);
  const [opened, setOpened] = useState<string | null>(null);
  const stale = opened !== null && opened !== version;
  const reset = () => setOpened(null);
  const conflict = stale && (
    <div role="alert">
      <p>
        {t(
          "This form changed on another device. Copy your edits before reloading.",
          "البيانات دي اتغيّرت على جهاز تاني. انسخ تعديلاتك قبل إعادة التحميل.",
        )}
      </p>
      <button className="text-action" type="button" onClick={reset}>
        {t("Reload latest version", "حمّل آخر نسخة")}
      </button>
    </div>
  );
  return { key: opened ?? version, begin: () => setOpened(opened ?? version), stale, reset, conflict };
}
