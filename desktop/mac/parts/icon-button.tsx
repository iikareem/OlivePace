import type { MouseEvent, ReactNode } from "react";

export function IconButton(p: { label: string; children: ReactNode; onClick?: (event: MouseEvent) => void; current?: boolean }) {
  return (
    <button type="button" className="ib" aria-label={p.label} title={p.label} onClick={p.onClick} style={p.current ? { background: "var(--press)", color: "var(--primary)" } : undefined}>
      {p.children}
    </button>
  );
}
