export function Meter(p: { value: number; max: number; label: string }) {
  const width = p.max > 0 ? Math.min(100, (p.value / p.max) * 100) : 0;
  return (
    <div className="meter" role="meter" aria-label={p.label} aria-valuenow={p.value} aria-valuemin={0} aria-valuemax={p.max}>
      <i style={{ width: `${width}%` }} />
    </div>
  );
}
