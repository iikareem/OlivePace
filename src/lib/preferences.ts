export type Locale = "en" | "ar-EG";
export type Theme = "system" | "light" | "dark";
export const defaultPalette = "classic";
export const palettes = [defaultPalette, "olive", "ocean", "lavender", "sakura", "autumn", "sand", "graphite", "mint"] as const;
export type Palette = (typeof palettes)[number];
export type Preferences = { locale: Locale; theme: Theme; palette?: Palette };

export const preferenceCookies = {
  locale: "olivepace-locale",
  theme: "olivepace-theme",
  palette: "olivepace-palette",
} as const;

export function parsePreferences(locale?: string, theme?: string, palette?: string): Preferences {
  return {
    ...(palette && palettes.includes(palette as Palette) ? { palette: palette as Palette } : {}),
    locale: locale === "ar-EG" ? locale : "en",
    theme: theme === "dark" || theme === "light" ? theme : "system",
  };
}

export function directionFor(locale: Locale) {
  return locale === "ar-EG" ? "rtl" : "ltr";
}
