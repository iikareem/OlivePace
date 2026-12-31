export function Toast(p: { text: string; undo?: () => void; undoLabel: string }) {
  return (
    <div className="toast" role="status">
      <span>{p.text}</span>
      {p.undo ? <button type="button" onClick={p.undo} style={{ opacity: 0.75 }}>{p.undoLabel}</button> : null}
    </div>
  );
}
