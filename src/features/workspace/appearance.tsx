import { Check } from "lucide-react";
import { palettes, type Palette, type Theme } from "@/lib/preferences";
import { copy } from "../sign-in/copy";
import type { Screen } from "./model";

const labels: Record<Palette, [string, string]> = {
  classic: ["OlivePace Classic", "أوليف بيس كلاسيك"],
  olive: ["Olive", "زيتوني"],
  ocean: ["Ocean", "بحر"],
  lavender: ["Lavender", "لافندر"],
  sakura: ["Sakura", "ساكورا"],
  autumn: ["Autumn", "خريف"],
  sand: ["Sand", "رملي"],
  graphite: ["Graphite", "جرافيت"],
  mint: ["Mint", "نعناعي"],
};

export function Appearance({ screen }: { screen: Screen }) {
  const { locale, t, palette, theme, update } = screen;
  return (
    <section className="op-panel appearance-panel">
      <h2>{t("Appearance", "شكل التطبيق")}</h2>
      <label className="mode-choice">
        {t("Mode", "الوضع")}
        <select name="appearance" value={theme} onChange={(event) => update({ theme: event.target.value as Theme })}>
          {(["system", "light", "dark"] as const).map((id) => (
            <option key={id} value={id}>{copy[locale].themes[id]}</option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend className="subtle mb-2">{t("Color theme", "ألوان التطبيق")}</legend>
        <div className="palette-grid">
          {palettes.map((id) => (
            <button
              key={id}
              data-palette={id}
              aria-pressed={id === palette}
              onClick={() => update({ palette: id })}
            >
              <span className="palette-preview" aria-hidden="true">
                {palette === id && <Check size={14} strokeWidth={3} />}
              </span>
              {t(...labels[id])}
            </button>
          ))}
        </div>
      </fieldset>
    </section>
  );
}
