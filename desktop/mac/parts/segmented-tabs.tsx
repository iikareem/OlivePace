export function SegmentedTabs<T extends string>(p: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist" aria-label={p.label} style={{ display: "grid", gridTemplateColumns: `repeat(${p.options.length},1fr)`, marginBottom: 8, textAlign: "center" }}>
      {p.options.map((option) => (
        <button key={option.value} type="button" role="tab" aria-selected={option.value === p.value} onClick={() => p.onChange(option.value)} style={{ justifyContent: "center", padding: 0 }}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
