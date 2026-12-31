import { beforeAll, expect, it } from "vitest";
import { fixture } from "../design/fixture";
import { parse, parseDate, parseMinutes, parseTime, type Kind } from "./parse";

beforeAll(() => {
  process.env.TZ = "Africa/Cairo";
});

const now = Date.parse("2026-12-31T09:54:00+02:00");
const categories = fixture("en").categories ?? [];
const ctx = { kind: "task" as const, now, weekLocale: "en" as const, categories };

function fields(text: string, kind: Kind = "task") {
  return parse(text, { ...ctx, kind });
}

function untouched(text: string, kind: Kind = "task") {
  expect(fields(text, kind)).toEqual({ title: text, spans: [] });
}

it("reads a full English task line", () => {
  const parsed = fields("Choose cover images tomorrow 3pm 45m !high");
  expect(parsed.title).toBe("Choose cover images");
  expect(parsed.date).toBe("2027-01-01");
  expect(parsed.time).toBe("15:00");
  expect(parsed.minutes).toBe(45);
  expect(parsed.priority).toBe(2);
});

it("reads next weekday, weekday and this week's remaining days", () => {
  expect(fields("Plan trip next fri").date).toBe("2027-01-08");
  expect(fields("Plan trip next monday").date).toBe("2027-01-04");
  expect(fields("Plan trip sat").date).toBe("2027-01-02");
  expect(fields("Plan trip thu").date).toBe("2027-01-07");
});

it("reads a day and month with a length", () => {
  const parsed = fields("Pay rent 5 jan 1h 30m");
  expect(parsed.date).toBe("2027-01-05");
  expect(parsed.minutes).toBe(90);
  expect(parsed.title).toBe("Pay rent");
});

it("reads weekly and daily repeats", () => {
  const weekly = fields("Water plants every monday");
  expect(weekly.repeat).toBe("weekly");
  expect(weekly.date).toBe("2027-01-04");
  const daily = fields("Journal every day 10m");
  expect(daily.repeat).toBe("daily");
  expect(daily.minutes).toBe(10);
});

it("puts a time alone on today or tomorrow", () => {
  expect(fields("Standup 9am").date).toBe("2027-01-01");
  expect(fields("Standup 9am").time).toBe("09:00");
  expect(fields("Lunch 1pm").date).toBe("2026-12-31");
  expect(fields("Lunch 1pm").time).toBe("13:00");
});

it("reads an existing or new category", () => {
  const design = fields("Sketch #design 1h");
  expect(design.category).toEqual({ id: categories.find((item) => item.name === "Design")!.id });
  expect(design.minutes).toBe(60);
  expect(fields("Quotes #Research").category).toEqual({ name: "Research" });
});

it("reads habit days and a weekly target", () => {
  const days = fields("Stretch mon, wed and fri", "habit");
  expect(days.days).toEqual([1, 3, 5]);
  expect(days.target).toBe(3);
  expect(fields("Read 3 times a week", "habit").target).toBe(3);
});

it("reads block ranges", () => {
  expect(fields("Case study 2-3:30pm", "block").range).toEqual({ from: "14:00", to: "15:30" });
  expect(fields("Workshop 11-1pm", "block").range).toEqual({ from: "11:00", to: "13:00" });
});

it("reads a goal target date", () => {
  expect(fields("Publish site by 21 jan", "goal").date).toBe("2027-01-21");
});

it("reads Egyptian Arabic dates, times and lengths", () => {
  const intro = fields("اكتب مقدمة العرض بكره الساعة ٣ العصر ٤٥ دقيقة");
  expect(intro.date).toBe("2027-01-01");
  expect(intro.time).toBe("15:00");
  expect(intro.minutes).toBe(45);
  const meeting = fields("اجتماع يوم الأحد ساعة ونص");
  expect(meeting.date).toBe("2027-01-03");
  expect(meeting.minutes).toBe(90);
  expect(fields("راجع بعد بكره").date).toBe("2027-01-02");
});

it.each([
  ["رياضة كل يوم نص ساعة", "رياضة", 30, "2026-12-31"],
  ["مذاكرة ربع ساعة بكره", "مذاكرة", 15, "2027-01-01"],
  ["مذاكرة ساعة وربع بكره", "مذاكرة", 75, "2027-01-01"],
])("reads the Arabic part-hour in %s", (text, title, minutes, date) => {
  const parsed = fields(text);
  expect([parsed.title, parsed.minutes, parsed.date]).toEqual([title, minutes, date]);
});

it.each([["نص ساعة", 30], ["ربع ساعة", 15], ["ساعة وربع", 75], ["ساعة ونص", 90], ["ساعة", 60]])(
  "reads the length %s on its own", (text, minutes) => expect(parseMinutes(text)).toBe(minutes));

it.each([
  "صلّح ربع ساعة الحائط",
  "Read chapter 3",
  "Buy 2 tickets",
  "Review Monday's notes",
  "Ideas may work",
  "Pay 31 feb",
  "Call at 25:00",
  'Read "every day" book',
  "Pay rent every month",
  "Pay today's bill",
  "Pay today’s bill",
  "Buy 5 mayonnaise jars",
  "Write weekly report",
  "Send the daily standup notes",
  "Buy 3m cable",
  "Watch 2h documentary",
  "Order 2 hammers",
  "Learn C#sharp",
  "Meet Sat Nam",
  "Read about sunday school",
  "Buy 12 decorations",
  "Visit Marseille on 3 marathon",
  "Compare the 2.30pm-4pm slots",
  "درس الساعة",
  "ساعة الحائط",
  "كلم أحمد بكرهه",
])("leaves the task %s unchanged", (text) => untouched(text));

it.each<[string, Kind]>([
  ["Read pages 2-3", "block"],
  ["Sleep 11pm-1am", "block"],
  ["Sleep 11pm to 1am", "block"],
  ["Nap 2pm-1pm", "block"],
  ["Call tomorrow", "idea"],
  ["Sun screen", "habit"],
  ["Read daily news", "habit"],
  ["Walk 9am", "habit"],
])("leaves %s unchanged as a %s", (text, kind) => untouched(text, kind));

it("reads a bare word at the end even when the same word starts the name", () => {
  const parsed = fields("Sat Nam meeting sunday");
  expect(parsed.title).toBe("Sat Nam meeting");
  expect(parsed.date).toBe("2027-01-03");
});

it("keeps a length apart from the date or time after it", () => {
  const date = fields("Pay rent 1h 5 jan");
  expect([date.title, date.minutes, date.date]).toEqual(["Pay rent", 60, "2027-01-05"]);
  const time = fields("Call Mona 1h 3pm");
  expect([time.title, time.minutes, time.time]).toEqual(["Call Mona", 60, "15:00"]);
});

it("reads a prefixed weekday, repeat or length anywhere", () => {
  expect(fields("Meet on sunday with Mona")).toMatchObject({ title: "Meet with Mona", date: "2027-01-03" });
  expect(fields("Run for 3m around the block")).toMatchObject({ title: "Run around the block", minutes: 3 });
  expect(fields("Water every monday the plants")).toMatchObject({ title: "Water the plants", repeat: "weekly" });
});

it("reads priorities in both languages", () => {
  expect(fields("Pay rent !low").priority).toBe(0);
  expect(fields("ادفع الإيجار !عالية")).toMatchObject({ title: "ادفع الإيجار", priority: 2 });
  expect(fields("ادفع الإيجار !متوسطة").priority).toBe(1);
  expect(fields("ادفع الإيجار !قليلة").priority).toBe(0);
});

it("reads Arabic repeats and habit days", () => {
  expect(fields("اسقي الزرع كل يوم")).toMatchObject({ title: "اسقي الزرع", repeat: "daily" });
  expect(fields("اسقي الزرع كل أسبوع")).toMatchObject({ title: "اسقي الزرع", repeat: "weekly" });
  expect(fields("تمرين كل الأحد", "task")).toMatchObject({ title: "تمرين", repeat: "weekly", date: "2027-01-03" });
  expect(fields("تمرين كل يوم", "habit").days).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(fields("تمرين ٣ مرات في الأسبوع", "habit")).toMatchObject({ title: "تمرين", target: 3 });
});

it("carries the afternoon into the end of a range", () => {
  expect(fields("Study 10am-2", "block").range).toEqual({ from: "10:00", to: "14:00" });
  expect(fields("Review 14:00 to 15:00", "block").range).toEqual({ from: "14:00", to: "15:00" });
});

it("skips a leap day that next year does not have", () => {
  const at = Date.parse("2028-03-02T10:00:00+02:00");
  expect(parse("Pay 29 feb", { ...ctx, now: at })).toEqual({ title: "Pay 29 feb", spans: [] });
});

it("reads a trailing weekly repeat and a weekday beside a time", () => {
  const weekly = fields("Pay rent weekly");
  expect(weekly.repeat).toBe("weekly");
  expect(weekly.date).toBe("2026-12-31");
  expect(weekly.title).toBe("Pay rent");
  const sunday = fields("Call Mona sunday 3pm");
  expect(sunday.date).toBe("2027-01-03");
  expect(sunday.time).toBe("15:00");
  expect(sunday.title).toBe("Call Mona");
  const report = fields("Report by friday morning");
  expect(report.date).toBe("2027-01-01");
  expect(report.title).toBe("Report morning");
});

it("keeps a local time across midnight and the new year", () => {
  const late = parse("Standup 9am", { ...ctx, now: Date.parse("2026-12-31T23:59:00+02:00") });
  expect(late.date).toBe("2027-01-01");
  expect(late.time).toBe("09:00");
  const early = parse("Lunch 1pm", { ...ctx, now: Date.parse("2027-01-01T00:01:00+02:00") });
  expect(early.date).toBe("2027-01-01");
  expect(early.time).toBe("13:00");
});

it("uses Saturday as the first day when the week locale is Arabic", () => {
  const saturday = { ...ctx, weekLocale: "ar-EG" as const };
  expect(parse("Plan trip next fri", saturday).date).toBe("2027-01-08");
  expect(parse("Plan trip next sat", saturday).date).toBe("2027-01-02");
  expect(parse("Plan trip next sat", ctx).date).toBe("2027-01-09");
  expect(parse("Plan trip next week", saturday).date).toBe("2027-01-02");
});

it("returns an ignored field's words to the title", () => {
  const parsed = parse("Choose cover images tomorrow 3pm", { ...ctx, ignored: ["date"] });
  expect(parsed.date).toBeUndefined();
  expect(parsed.title).toContain("tomorrow");
  expect(parsed.time).toBe("15:00");
  expect(parse("Water plants every monday", { ...ctx, ignored: ["repeat"] })).toEqual({
    title: "Water plants every monday",
    spans: [],
  });
});

it("keeps a local clock time on daylight-saving days", () => {
  const cairoSpring = parseDate("24 apr 9am", { now: Date.parse("2026-04-01T12:00:00+02:00"), weekLocale: "en" });
  expect(cairoSpring).toEqual({ date: "2026-04-24", time: "09:00" });
  const cairoAutumn = parseDate("30 oct 9am", { now: Date.parse("2026-10-01T12:00:00+03:00"), weekLocale: "en" });
  expect(cairoAutumn).toEqual({ date: "2026-10-30", time: "09:00" });
  expect(parseMinutes("1h 30")).toBe(90);
  expect(parseMinutes("45")).toBe(45);
});

it("keeps a Berlin local clock time on daylight-saving days", () => {
  process.env.TZ = "Europe/Berlin";
  try {
    expect(new Date(2026, 2, 28).getTimezoneOffset()).toBe(-60);
    expect(new Date(2026, 2, 30).getTimezoneOffset()).toBe(-120);
    expect(parseDate("29 mar 9am", { now: Date.parse("2026-03-01T12:00:00+01:00"), weekLocale: "en" })).toEqual({
      date: "2026-03-29",
      time: "09:00",
    });
    expect(parseDate("25 oct 9am", { now: Date.parse("2026-10-01T12:00:00+02:00"), weekLocale: "en" })).toEqual({
      date: "2026-10-25",
      time: "09:00",
    });
  } finally {
    process.env.TZ = "Africa/Cairo";
  }
});

it("reads a time on its own, where a bare number is an hour", () => {
  const at = (text: string) => parseTime(text, now);
  expect(at("3pm")).toBe("15:00");
  expect(at("15:30")).toBe("15:30");
  expect(at("9")).toBe("09:00");
  expect(at("١٤")).toBe("14:00");
  expect(at("الساعة ٣ العصر")).toBe("15:00");
  expect(at("24")).toBeNull();
  expect(at("soon")).toBeNull();
});
