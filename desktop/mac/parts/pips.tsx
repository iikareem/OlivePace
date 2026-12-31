import type { Locale } from "@/lib/preferences";
import { numerals, words } from "../text";

export function Pips({ locale, done, rounds, fraction }: { locale: Locale; done: number; rounds: number; fraction: number }) {
  const t = words(locale);
  return (
    <div className="pips" role="img" aria-label={numerals(t(`Round ${done + 1} of ${rounds}`, `جولة ${done + 1} من ${rounds}`), locale)}>
      {Array.from({ length: rounds }, (_, index) => (
        <i key={index} className={index < done ? "on" : index === done ? "cur" : undefined}
          style={index === done ? { ["--at" as string]: `${Math.round(fraction * 100)}%` } : undefined} />
      ))}
    </div>
  );
}
