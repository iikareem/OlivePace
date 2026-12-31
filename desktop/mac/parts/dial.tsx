import type { ReactNode } from "react";

// "turn" changes when a sweep starts again, so the ring jumps back instead of unwinding.
export function Dial(p: { size: number; stroke: number; fraction: number | null; paused?: boolean; turn?: number; children?: ReactNode }) {
  const r = p.size / 2 - p.stroke;
  return (
    <div className="dial" style={{ width: p.size, height: p.size, ["--w" as string]: p.stroke }}>
      <svg viewBox={`0 0 ${p.size} ${p.size}`} aria-hidden="true">
        <circle className="a" cx={p.size / 2} cy={p.size / 2} r={r} />
        {p.fraction ? <circle key={p.turn} className="b" opacity={p.paused ? 0.45 : undefined} cx={p.size / 2} cy={p.size / 2} r={r} pathLength={1} strokeDasharray={`${p.fraction} 1.2`} /> : null}
      </svg>
      <div className="c">{p.children}</div>
    </div>
  );
}
