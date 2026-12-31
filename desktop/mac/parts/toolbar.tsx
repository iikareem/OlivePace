import type { ReactNode } from "react";

export function Toolbar(p: { title: string; context?: string; children?: ReactNode }) {
  return (
    <header className="bar" data-tauri-drag-region="deep">
      <h1 id="page-title" tabIndex={-1}>{p.title}</h1>
      {p.context ? <span>{p.context}</span> : null}
      <span className="sp" />
      {p.children}
    </header>
  );
}
