import type { ReactNode } from "react";
import type { Translate } from "@/features/workspace/model";
import { Sheet } from "./sheet";

export function Confirm(p: { t: Translate; title: string; action: string; children: ReactNode; close: () => void; confirm: () => void }) {
  return (
    <Sheet
      title={p.title}
      width={400}
      close={p.close}
      footer={(
        <>
          <span className="sp" />
          <button type="button" className="btn" onClick={p.close}>{p.t("Cancel", "إلغاء")}</button>
          <button type="button" className="btn danger" data-sheet-submit onClick={() => { p.confirm(); p.close(); }}>{p.action}</button>
        </>
      )}
    >
      <div className="sub" style={{ padding: "0 22px 14px" }}>{p.children}</div>
    </Sheet>
  );
}
