import type { ReactNode } from "react";

export function FormRow(p: { label: string; children: ReactNode }) {
  return <div className="fr"><div className="sub">{p.label}</div>{p.children}</div>;
}
