import { defaultPalette, directionFor, palettes, parsePreferences, preferenceCookies, type Preferences } from "./preferences";

const key = "olivepace:appearance:v1";

// Static offline HTML and the desktop shell cannot resolve request cookies.
// Only allow known display values to touch the root, before styles are painted.
export const appearanceBoot = `try{
  const el=document.documentElement;
  const v=JSON.parse(localStorage.getItem("${key}")||"{}");
  if(${JSON.stringify(palettes)}.includes(v.palette))el.dataset.palette=v.palette;
  if(["system","light","dark"].includes(v.theme))el.dataset.theme=v.theme;
  if(["en","ar-EG"].includes(v.locale)){el.lang=v.locale;el.dir=v.locale==="ar-EG"?"rtl":"ltr"}
}catch{}`;

export function localPreferences() {
  const root = document.documentElement;
  return parsePreferences(root.lang, root.dataset.theme, root.dataset.palette);
}

export function applyAppearance({ locale, theme, palette = defaultPalette }: Preferences, doc = document) {
  const root = doc.documentElement;
  root.lang = locale;
  root.dir = directionFor(locale);
  root.dataset.theme = theme;
  root.dataset.palette = palette;
  if (doc !== document) return;
  try {
    localStorage.setItem(key, JSON.stringify({ locale, theme, palette }));
    for (const [name, value] of Object.entries({ locale, theme, palette })) {
      const cookie = preferenceCookies[name as keyof Preferences];
      document.cookie = `${cookie}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }
  } catch {
    // Restricted browser storage must not block applying an in-memory preference.
  }
  const refresh = () => {
    const color = getComputedStyle(document.body).backgroundColor;
    document.querySelectorAll('meta[name="theme-color"]').forEach((tag) => tag.setAttribute("content", color));
  };
  refresh();
  const media = matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", refresh);
  return () => media.removeEventListener("change", refresh);
}
