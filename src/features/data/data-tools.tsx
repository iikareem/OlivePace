import { useMemo, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { localDay, type Data, type Screen } from "../workspace/model";
import { equivalent } from "../workspace/changes";
import { decodeBackup, download, encodeBackup, historyCsv, restorableItems } from "./backup";

export function DataTools({ screen, replace }: { screen: Screen; replace: (record: Data) => void }) {
  const { t, data, now } = screen;
  const prefix = "olivepace-" + localDay(now);
  const [preview, setPreview] = useState<{ file: Data; before: Data } | null>(null);
  const file = preview?.file;
  const stale = useMemo(() => !!preview && !equivalent(preview.before, data), [preview, data]);
  const [failed, setFailed] = useState(false);
  const inventory = useMemo(() => file ? restorableItems(file, data.inventory) : [], [file, data.inventory]);
  return (
    <section className="op-panel">
      <h2>{t("Your data", "بياناتك")}</h2>
      <div className="op-actions my-4">
        <button className="op-secondary" onClick={() => download(prefix + ".csv", historyCsv(data))}>
          <Download size={16} />
          {t("History CSV", "سجل CSV")}
        </button>
        <button className="op-secondary" onClick={() => download(prefix + ".json", encodeBackup(data))}>
          <Download size={16} />
          {t("Backup JSON", "نسخة JSON")}
        </button>
      </div>
      <label className="op-stack">
        <span className="op-row">
          <FileUp size={17} />
          {t("Preview a JSON backup", "راجع نسخة احتياطية")}
        </span>
        <input
          type="file"
          className="op-input"
          accept=".json,application/json"
          disabled={!!data.clock}
          onChange={async (e) => {
            const source = e.target.files?.[0];
            e.target.value = "";
            if (!source) return;
            setFailed(false);
            try {
              if (source.size > 20 * 1024 * 1024) throw new Error();
              setPreview({ file: decodeBackup(await source.text()), before: data });
            } catch {
              setFailed(true);
            }
          }}
        />
      </label>
      {data.clock && (
        <p className="subtle">{t("Finish the timer before restoring.", "خلّص المؤقت قبل الاسترجاع.")}</p>
      )}
      {failed && (
        <p role="alert">
          {t(
            "Check the backup format, links and file size (20 MB maximum).",
            "راجع صيغة النسخة والروابط والحجم (لحد ٢٠ ميجا).",
          )}
        </p>
      )}
      {file && (
        <Dialog
          title={t("Review backup", "راجع النسخة")}
          close={() => setPreview(null)}
          closeLabel={t("Close", "اقفل")}
        >
          <p className="my-4">
            {file.tasks.length} {t("tasks", "مهام")} · {file.habits.length} {t("habits", "عادات")} ·{" "}
            {file.goals.length} {t("goals", "أهداف")} · {file.history.length} {t("sessions", "جلسات")} ·{" "}
            {file.categories?.filter((c) => c.status !== "removed").length ?? 0} {t("categories", "تصنيفات")}
          </p>
          {inventory.length < file.inventory.length && (
            <p role="alert">
              {t(
                "Some cosmetics cost more than the restored XP allows. They won’t be imported.",
                "في أشكال تكلفتها أعلى من الرصيد بعد الاسترجاع. مش هنضيفها.",
              )}
            </p>
          )}
          <p>
            {t(
              "This replaces the entire current workspace. Download a backup of your current data first.",
              "ده هيستبدل كل البيانات الحالية. نزّل نسخة من بياناتك الأول.",
            )}
          </p>
          {stale && (
            <p role="alert" className="my-4">
              {t(
                "Your workspace has changed. Close this preview and review the backup again before replacing anything.",
                "بياناتك اتغيّرت. اقفل المعاينة وراجع النسخة من جديد قبل ما تستبدل أي حاجة.",
              )}
            </p>
          )}
          <div className="op-actions mt-4">
            <button
              className="op-secondary"
              onClick={() => download(prefix + "-before-restore.json", encodeBackup(data))}
            >
              {t("Back up current data", "نزّل بياناتك الحالية")}
            </button>
            <button
              className="text-action danger"
              disabled={stale || !!data.clock}
              onClick={() => {
                if (stale || data.clock) return;
                replace({
                  ...file,
                  inventory,
                  pot: file.pot && inventory.includes(file.pot) ? file.pot : undefined,
                });
                setPreview(null);
              }}
            >
              {t("Replace with backup", "استبدل بالنسخة")}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
