export function Segmented<T extends string>(p: { label: string; value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={p.label}>
      {p.options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === p.value} disabled={option.disabled} onClick={() => p.onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
