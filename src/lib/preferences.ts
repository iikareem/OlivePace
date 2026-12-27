export type Locale = "en" | "ar-EG";
export type Theme = "system" | "light" | "dark";
export type Preferences = { locale: Locale; theme: Theme };

export const preferenceCookies = {
  locale: "olivepace-locale",
  theme: "olivepace-theme",
} as const;

export function parsePreferences(locale?: string, theme?: string): Preferences {
  return {
    locale: locale === "ar-EG" ? locale : "en",
    theme: theme === "dark" || theme === "light" ? theme : "system",
  };
}

export function directionFor(locale: Locale) {
  return locale === "ar-EG" ? "rtl" : "ltr";
}
