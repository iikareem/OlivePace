import { digits } from "@/features/focus/clock";
import { localDay, shiftDay } from "@/features/workspace/model";
import type { Locale } from "@/lib/preferences";

export function words(locale: Locale) {
  return (en: string, ar: string) => locale === "en" ? en : ar;
}

export function numerals(text: string | number, locale: Locale) {
  return locale === "en" ? String(text) : String(text).replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]!);
}

// The app language decides the words, the Mac decides between 12 and 24 hours.
function twelveHour() {
  return !!new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
}

export function clockText(ms: number, locale: Locale, padded?: boolean) {
  const hour12 = twelveHour();
  return new Date(ms).toLocaleTimeString(locale === "en" ? hour12 ? "en-US" : "en-GB" : locale,
    { hour: padded && !hour12 ? "2-digit" : "numeric", minute: "2-digit", hour12 });
}

export function timeText(time: string, locale: Locale) {
  return clockText(Date.parse(`2000-01-01T${time}:00`), locale);
}

export function dateText(date: string, locale: Locale, format: Intl.DateTimeFormatOptions) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(locale === "en" ? "en-GB" : locale, format);
}

export function fullDate(date: string, locale: Locale) {
  const day = dateText(date, locale, { day: "numeric", month: "long" });
  return dateText(date, locale, { weekday: "long" }) + (locale === "en" ? ", " : " ") + day;
}

export function minutesText(minutes: number, locale: Locale) {
  const t = words(locale);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return numerals(t(`${minutes} min`, `${minutes} دقيقة`), locale);
  return numerals(t(`${hours}h${rest ? ` ${rest}m` : ""}`, `${hours} س${rest ? ` ${rest} د` : ""}`), locale);
}

export function dayText(date: string, now: number, locale: Locale, time?: string, within?: boolean) {
  const t = words(locale);
  const near = (en: string, ar: string) => t(within ? en.toLowerCase() : en, ar);
  const today = localDay(now);
  const day = date === today ? near("Today", "النهارده")
    : date === shiftDay(today, 1) ? near("Tomorrow", "بكره")
    : date === shiftDay(today, -1) ? near("Yesterday", "امبارح")
    : dateText(date, locale, { weekday: "short", day: "numeric", month: "short" });
  return time ? `${day}${t(",", "،")} ${timeText(time, locale)}` : day;
}

// Arabic counts change the noun: one, two, three to ten, then eleven and up.
export function countText(count: number, locale: Locale, en: [string, string], ar: [string, string, string, string]) {
  if (locale === "en") return `${count} ${count === 1 ? en[0] : en[1]}`;
  if (count === 1 || count === 2) return ar[count - 1]!;
  return numerals(`${count} ${count % 100 >= 3 && count % 100 <= 10 ? ar[2] : ar[3]}`, locale);
}

export const taskCount = (count: number, locale: Locale) => countText(count, locale, ["task", "tasks"], ["مهمة", "مهمتين", "مهام", "مهمة"]);
export const lineCount = (count: number, locale: Locale) => countText(count, locale, ["line", "lines"], ["سطر", "سطرين", "سطور", "سطر"]);

// Tight hours for charts: "9:00", or "9 AM" on a Mac with a 12-hour clock.
export function hourText(hour: number, locale: Locale) {
  return twelveHour()
    ? new Date(2000, 0, 1, hour).toLocaleTimeString(locale === "en" ? "en-US" : locale, { hour: "numeric", hour12: true })
    : numerals(`${hour}:00`, locale);
}

// Focused time in whole minutes. Less than a minute shows its seconds.
export function spanText(ms: number, locale: Locale) {
  const t = words(locale);
  if (ms > 0 && ms < 60_000) return numerals(digits(ms), locale);
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return numerals(t(`${rest} min`, `${rest} دقيقة`), locale);
  return numerals(t(`${hours} h${rest ? ` ${rest} min` : ""}`, `${hours} س${rest ? ` ${rest} د` : ""}`), locale);
}

export function exactText(ms: number, locale: Locale) {
  return ms % 60_000 ? numerals(digits(ms), locale) : spanText(ms, locale);
}

// "27 December – 2 January", with the year only where it could be misread.
export function periodText(first: string, last: string, today: string, locale: Locale) {
  if (first === last) return dateText(first, locale, { weekday: "long", day: "numeric", month: "long", ...(near(first, today) ? {} : { year: "numeric" }) });
  if (first.slice(5) === "01-01" && last === `${first.slice(0, 4)}-12-31`) return numerals(first.slice(0, 4), locale);
  const year = near(first, today) || near(last, today) ? {} : { year: "numeric" } as const;
  const long = Math.abs(Date.parse(last) - Date.parse(first)) > 300 * 86_400_000 ? { year: "numeric" } as const : year;
  const month = first.slice(0, 7) === last.slice(0, 7);
  return `${dateText(first, locale, month ? { day: "numeric" } : { day: "numeric", month: "long", ...(first.slice(0, 4) === last.slice(0, 4) ? {} : long) })} – ${dateText(last, locale, { day: "numeric", month: "long", ...long })}`;
}
const near = (day: string, today: string) => Math.abs(Date.parse(day) - Date.parse(today)) < 200 * 86_400_000;
