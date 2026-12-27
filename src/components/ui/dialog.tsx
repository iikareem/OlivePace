import { type ReactNode, useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

export function Dialog({title, close, closeLabel, children}: {
  title: string; close: () => void; closeLabel: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="op-dialog" aria-labelledby={id} onCancel={close}
    onClick={e=>{ if(e.target===ref.current) close(); }}>
    <div className="op-dialog-body">
      <div className="op-row justify-between">
        <h2 id={id}>{title}</h2>
        <button className="icon-button" type="button" onClick={close} aria-label={closeLabel}><X size={20}/></button>
      </div>
      {children}
    </div>
  </dialog>;
}
