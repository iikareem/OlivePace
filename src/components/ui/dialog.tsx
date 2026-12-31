import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";

export function Dialog({
  title,
  close,
  closeLabel,
  dismissible = true,
  icon,
  children,
}: {
  title: string;
  close: () => void;
  closeLabel: string;
  dismissible?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Let the native dialog restore focus while the opener is still connected.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={icon ? "op-dialog editor-dialog" : "op-dialog"}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) close();
      }}
      onClick={(e) => {
        if (dismissible && e.target === ref.current) close();
      }}
    >
      <div className="op-dialog-body">
        <div className="op-row justify-between">
          <h2 id={id}>{icon && <span className="editor-icon" aria-hidden="true">{icon}</span>}{title}</h2>
          {dismissible && (
            <button className="icon-button" type="button" onClick={close} aria-label={closeLabel}>
              <X size={20} />
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  );
}
