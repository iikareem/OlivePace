import { Globe2, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Locale, Theme } from "@/lib/preferences";
import { copy } from "./copy";

const themes = [
  { value: "system", Icon: Monitor },
  { value: "light", Icon: Sun },
  { value: "dark", Icon: Moon },
] as const;

type PreferencesBarProps = {
  locale: Locale;
  theme: Theme;
  onLanguageChange: (locale: Locale) => void;
  onThemeChange: (theme: Theme) => void;
};

export function PreferencesBar({
  locale,
  theme,
  onLanguageChange,
  onThemeChange,
}: PreferencesBarProps) {
  const labels = copy[locale];
  const target = locale === "en" ? "ar-EG" : "en";
  const language = target === "ar-EG" ? "العربية" : "English";

  return (
    <div className="flex items-center gap-1 sm:gap-4">
      <Button
        variant="ghost"
        className="rounded-full px-0 font-medium min-[360px]:px-1 sm:px-3"
        onClick={() => onLanguageChange(target)}
        lang={target}
      >
        <Globe2 aria-hidden="true" size={18} className="hidden min-[420px]:block" />
        {language}
      </Button>
      <fieldset className="flex rounded-full border border-line bg-tint">
        <legend className="sr-only">{labels.themeLabel}</legend>
        {themes.map(({ value, Icon }) => (
          <label
            className="relative grid size-11 place-items-center"
            key={value}
            title={labels.themes[value]}
          >
            <input
              className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-full"
              type="radio"
              name="theme"
              value={value}
              checked={theme === value}
              onChange={() => onThemeChange(value)}
              aria-label={labels.themes[value]}
            />
            <span className="theme-icon pointer-events-none grid size-9 place-items-center rounded-full text-secondary peer-checked:bg-surface peer-checked:text-primary peer-checked:shadow-sm peer-hover:text-primary">
              <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
