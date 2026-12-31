import { describe, expect, it } from "vitest";
import { startFocus } from "@/features/focus/actions";
import { saveProfile } from "@/features/focus/use-profile-draft";
import { emptyData, type Data } from "@/features/workspace/model";
import {
  keepProfileLook, keepSessionLook, liveLook, paint, profileLook, readStore, sceneForTime, scenes, storeKey, syncedFor, tidyScenes, type SceneId,
} from "./scenes";

const noon = new Date(2026, 11, 31, 12).getTime();
const night = new Date(2026, 11, 31, 21).getTime();
const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    data,
  };
};

describe("Focus backgrounds", () => {
  it("names the eleven scenes and keeps the app's own names for the three already there", () => {
    expect(Object.keys(scenes)).toEqual(["plain", "dawn", "morning", "sunset", "evening", "rain", "winter", "nile", "lavender", "cove", "desert"]);
    expect(scenes.plain).toMatchObject({ en: "Plain", ar: "سادة" });
    expect(scenes.morning).toMatchObject({ en: "Olive grove", ar: "شجر الزيتون", text: "dark" });
    expect(scenes.evening).toMatchObject({ en: "Moonlight", ar: "ضوء القمر", text: "light" });
    expect(scenes.nile).toMatchObject({ en: "Nile evening", ar: "ليل النيل", text: "light", family: "places" });
    expect(scenes.dawn.haze).toBe("#f6dedadc");
    expect(scenes.desert.veil).toBe("linear-gradient(#101d2d84,#101d2d00 64%)");
  });

  it("syncs Plain as plain, dark text as morning and light text as evening", () => {
    const synced: Record<SceneId, string> = {
      plain: "plain", dawn: "morning", morning: "morning", sunset: "morning", evening: "evening",
      rain: "morning", winter: "morning", nile: "evening", lavender: "morning", cove: "morning", desert: "evening",
    };
    for (const id of Object.keys(synced) as SceneId[]) expect(syncedFor(id), id).toBe(synced[id]);
  });

  it("picks Dawn, Olive grove, Sunset and Moonlight by the clock, including midnight", () => {
    const at = (hours: number, minutes = 0) => new Date(2026, 11, 31, hours, minutes).getTime();
    expect(sceneForTime(at(0, 0))).toBe("evening");
    expect(sceneForTime(at(4, 59))).toBe("evening");
    expect(sceneForTime(at(5, 0))).toBe("dawn");
    expect(sceneForTime(at(7, 59))).toBe("dawn");
    expect(sceneForTime(at(8, 0))).toBe("morning");
    expect(sceneForTime(at(16, 59))).toBe("morning");
    expect(sceneForTime(at(17, 0))).toBe("sunset");
    expect(sceneForTime(at(19, 59))).toBe("sunset");
    expect(sceneForTime(at(20, 0))).toBe("evening");
    expect(sceneForTime(at(23, 59))).toBe("evening");
  });

  const started = (change: Partial<Data> = {}): Data => {
    const data = { ...emptyData(), ...change };
    return { ...data, ...startFocus(data, null, noon) };
  };

  it("treats missing, bad and old stored data as no choice", () => {
    const store = memory();
    const profile = { id: "default", background: "evening" } as const;
    for (const text of [null, "{", "null", JSON.stringify(["nile"]), JSON.stringify({ default: { scene: "nile" } }),
      JSON.stringify({ default: { scene: "photo", follow: false, synced: "evening" } })]) {
      if (text !== null) store.setItem(storeKey, text);
      expect(readStore(store), String(text)).toEqual({});
      expect(profileLook(profile, noon, store)).toEqual({ scene: "evening", follow: false });
    }
  });

  it("keeps a choice for each profile and drops it for good when another device changes the background", () => {
    const store = memory();
    const deep = { ...emptyData().profile, id: "deep", title: "Deep", background: "morning" as const };
    let data: Data = { ...emptyData(), profiles: [deep] };
    data = { ...data, ...paint(data, "default", { scene: "nile", follow: false }, store) };
    data = { ...data, ...paint(data, "deep", { scene: "rain", follow: false }, store) };
    expect([data.profile.background, data.profiles[0]!.background]).toEqual(["evening", "morning"]);
    expect([profileLook(data.profile, noon, store).scene, profileLook(data.profiles[0]!, noon, store).scene]).toEqual(["nile", "rain"]);
    const elsewhere: Data = { ...data, profile: { ...data.profile, background: "morning" } };
    expect(profileLook(elsewhere.profile, noon, store).scene).toBe("morning");
    tidyScenes(elsewhere, store);
    expect(profileLook(data.profile, noon, store).scene).toBe("evening");
    expect(Object.keys(readStore(store))).toEqual(["deep"]);
    tidyScenes({ ...elsewhere, profiles: [] }, store);
    expect(readStore(store)).toEqual({});
  });

  it("follows the time of day without touching the synced background", () => {
    const store = memory();
    let data = emptyData();
    data = { ...data, ...paint(data, "default", { scene: "cove", follow: false }, store) };
    const { background } = data.profile;
    data = { ...data, ...paint(data, "default", { scene: "cove", follow: true }, store) };
    expect(data.profile.background).toBe(background);
    expect(liveLook(data, noon, store)).toEqual({ scene: "morning", follow: true });
    expect(liveLook(data, night, store)).toEqual({ scene: "evening", follow: true });
  });

  it("paints the running session and its profile together, and leaves another profile's session alone", () => {
    const store = memory();
    let data = started();
    data = { ...data, ...paint(data, "default", { scene: "desert", follow: false }, store) };
    expect([data.profile.background, data.clock!.settings!.background]).toEqual(["evening", "evening"]);
    expect(liveLook(data, noon, store).scene).toBe("desert");
    expect(liveLook({ ...data, clock: null }, noon, store).scene).toBe("desert");
    const deep = { ...data.profile, id: "deep", title: "Deep" };
    data = { ...data, ...saveProfile(data, deep) };
    data = { ...data, ...paint(data, "deep", { scene: "winter", follow: false }, store) };
    expect(data.clock!.settings!.background).toBe("evening");
    expect(liveLook(data, noon, store).scene).toBe("desert");
  });

  it("gives the profile its own picture back after a session with another one", () => {
    const store = memory();
    let data = emptyData();
    data = { ...data, ...paint(data, "default", { scene: "rain", follow: false }, store) };
    data = started(data);
    data = { ...data, clock: { ...data.clock!, settings: { ...data.clock!.settings!, background: "morning" } } };
    keepSessionLook({ scene: "winter", follow: false }, "morning", store);
    tidyScenes(data, store);
    expect(liveLook(data, noon, store).scene).toBe("winter");
    data = { ...data, clock: null };
    tidyScenes(data, store);
    expect(liveLook(data, noon, store).scene).toBe("rain");
    expect(liveLook(started(data), noon, store).scene).toBe("rain");
  });

  it("keeps what a running session shows when only its profile changes", () => {
    const store = memory();
    let data = emptyData();
    data = { ...data, ...paint(data, "default", { scene: "rain", follow: false }, store) };
    data = started(data);
    keepProfileLook(data, "default", { scene: "nile", follow: false }, "evening", store);
    data = { ...data, ...saveProfile(data, { ...data.profile, background: "evening" }) };
    expect(liveLook(data, noon, store).scene).toBe("rain");
    expect(liveLook({ ...data, clock: null }, noon, store).scene).toBe("nile");
    const fresh = memory();
    data = started({ profile: { ...emptyData().profile, background: "morning" } });
    keepProfileLook(data, "default", { scene: "winter", follow: false }, "morning", fresh);
    expect([liveLook(data, noon, fresh).scene, liveLook({ ...data, clock: null }, noon, fresh).scene]).toEqual([data.profile.background, "winter"]);
  });
});
