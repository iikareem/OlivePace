import { expect, it } from "vitest";
import { emptyData } from "../workspace/model";
import { decodeBackup, encodeBackup } from "../data/backup";
import { dataSchema } from "../data/schema";
import { autoAdvance, extend, finishFocus, startFocus, takeSuggestion } from "./actions";
import { minute, pauseClock, resumeClock } from "./clock";
import { boundaryKey, phaseSound } from "./alerts";
import { quiet, type SoundPreferences } from "./sounds";

const device = crypto.randomUUID();
const other = crypto.randomUUID();
const audio: SoundPreferences = { ...quiet, focus: "zen", short: "wood", long: "crystal" };

function session() {
  const data = { ...emptyData(), alertDevice: device, audio, notifications: true };
  data.profile = { ...data.profile, duration: 1, short: 2, long: 2, rounds: 2, autoBreak: true };
  return { ...data, ...startFocus(data, null, 1000) };
}

it("elects one device until the next phase and one key across pauses", () => {
  const data = session();
  const clock = data.clock!;
  const key = boundaryKey(clock, device);
  expect(key).toBeTruthy();
  expect(boundaryKey(clock, other)).toBeNull();
  expect(boundaryKey(pauseClock(clock, 1500), device)).toBeNull();
  expect(boundaryKey(resumeClock(pauseClock(clock, 1500), 2500), device)).toBe(key);
  expect(boundaryKey(extend(data, 5, 61000).clock!, device)).not.toBe(key);
  const changed = { ...data, alertDevice: other };
  const rest = autoAdvance(changed, 1000 + minute)!.clock;
  expect(boundaryKey(rest, device)).toBeNull();
  expect(boundaryKey(rest, other)).toBeTruthy();
  expect(autoAdvance(changed, 1000 + minute + 2001)).toBeNull();
});

it("classifies equal-duration breaks by rounds and a Flowtime rest as short", () => {
  const data = session();
  expect(phaseSound(data.clock!, audio)).toBe("zen");
  expect(phaseSound(finishFocus(data, 61000, true).clock!, audio)).toBe("wood");
  const completed = finishFocus({ ...data, rounds: 1 }, 61000);
  expect(phaseSound(takeSuggestion({ ...data, ...completed }, 63000).clock!, audio)).toBe("crystal");
  const flow = { ...data, clock: null, profile: { ...data.profile, mode: "flowtime" as const } };
  const active = { ...flow, ...startFocus(flow, null, 1000), rounds: 2 };
  expect(boundaryKey(active.clock!, device)).toBeNull();
  expect(phaseSound(finishFocus(active, 61000, true).clock!, audio)).toBe("wood");
});

it("accepts old data and preserves free sound preferences without exporting device consent", () => {
  expect(dataSchema.safeParse(emptyData()).success).toBe(true);
  const data = { ...session(), palette: "lavender" as const, theme: "dark" as const };
  const encoded = encodeBackup(data, 2000);
  expect(encoded).not.toContain(device);
  expect(data.clock!.alertDevice).toBe(device);
  const backup = decodeBackup(encoded);
  expect(backup).toMatchObject({ audio, palette: "lavender", theme: "dark" });
  expect(backup.notifications).toBe(false);
  expect(backup.alertDevice).toBeUndefined();
  for (const patch of [{ volume: 101 }, { focus: "remote" }, { muted: 0 }])
    expect(dataSchema.safeParse({ ...data, audio: { ...audio, ...patch } }).success).toBe(false);
});
