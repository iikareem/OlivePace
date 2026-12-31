import type { ComponentProps, ReactNode } from "react";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import type { Translate } from "../workspace/model";
import "./editor.css";

type EditorProps = {
  t: Translate;
  title: string;
  icon: LucideIcon;
  close: () => void;
  submit: string;
  disabled?: boolean;
  actions?: ReactNode;
  children: ReactNode;
  onSubmit: ComponentProps<"form">["onSubmit"];
  onChange?: () => void;
};

export function Editor({ t, title, icon: Icon, close, submit, disabled, actions, children, onSubmit, onChange }: EditorProps) {
  return (
    <Dialog icon={<Icon size={20} />} title={title} close={close} closeLabel={t("Close", "اقفل")}>
      <form className="op-form editor-form" onSubmit={onSubmit} onChange={onChange}>
        <div className="editor-body">{children}</div>
        <div className="editor-footer">
          {actions}
          <button className="text-action cancel-action" type="button" onClick={close}>
            {t("Cancel", "إلغاء")}
          </button>
          <button className="op-primary" type="submit" disabled={disabled}>
            <Check size={17} />{submit}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Segments({ label, name, options, value, change }: {
  label: string;
  name?: string;
  options: [string, ReactNode][];
  value: string;
  change: (value: string) => void;
}) {
  return (
    <div className="editor-segments" role="group" aria-label={label}>
      {name && <input type="hidden" name={name} value={value} />}
      {options.map(([id, text]) => (
        <button type="button" key={id} aria-pressed={value === id} data-value={id} onClick={() => change(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function ExtraFields({ label, icon: Icon, children, className, summary }: {
  label: string;
  icon: LucideIcon;
  children: ReactNode;
  className?: string;
  summary?: string;
}) {
  return (
    <details className={"extra-fields " + (className ?? "")}>
      <summary>
        <Icon size={17} /><span>{label}</span>{summary && <small>{summary}</small>}<ChevronDown size={16} />
      </summary>
      <div className="extra-body">{children}</div>
    </details>
  );
}
