import type { Data, Profile } from "@/features/workspace/model";

export const storeKey = "olivepace:scenes:v1";
export const sceneIds = ["plain", "dawn", "morning", "sunset", "evening", "rain", "winter", "nile", "lavender", "cove", "desert"] as const;
export type SceneId = (typeof sceneIds)[number];
export type Synced = "plain" | "morning" | "evening";
// What this Mac adds to a synced background. `synced` is the background it was chosen with.
export type SceneChoice = { scene: SceneId; follow: boolean; synced: Synced };
export type Look = { scene: SceneId; follow: boolean };
type Painted = Pick<Profile, "id" | "background">;
export type Session = { clock?: { settings?: Painted } | null; oneOff?: Painted; breakProfile?: Painted; profile: Painted };
export type Scene = {
  id: SceneId; en: string; ar: string; text: "dark" | "light"; haze: string; veil: string;
  family: "grove" | "places" | "plain"; file: string; small: string;
};
type Box = { getItem(key: string): string | null; setItem(key: string, value: string): void };

const pictured = (
  id: Exclude<SceneId, "plain">, en: string, ar: string, text: "dark" | "light", haze: string, veil: string,
  family: "grove" | "places", file: string,
): Scene => ({ id, en, ar, text, haze, veil, family, file, small: `${id}-small.webp` });

export const scenes: Record<SceneId, Scene> = {
  plain: { id: "plain", en: "Plain", ar: "سادة", text: "dark", haze: "#f5f8f700", veil: "linear-gradient(transparent,transparent)", family: "plain", file: "", small: "" },
  dawn: pictured("dawn", "Dawn", "الفجر", "dark", "#f6dedadc", "linear-gradient(#f6deda77,#f6deda00 64%)", "grove", "dawn.webp"),
  morning: pictured("morning", "Olive grove", "شجر الزيتون", "dark", "#fbf0d8dc", "linear-gradient(#fbf0d877,#fbf0d800 64%)", "grove", "grove-morning.webp"),
  sunset: pictured("sunset", "Sunset", "الغروب", "dark", "#ffe2badc", "linear-gradient(#ffe2ba77,#ffe2ba00 64%)", "grove", "sunset.webp"),
  evening: pictured("evening", "Moonlight", "ضوء القمر", "light", "#0b1417eb", "linear-gradient(#0b141784,#0b141700 64%)", "grove", "grove-evening.webp"),
  rain: pictured("rain", "Rain", "المطر", "dark", "#d9e5dcdc", "linear-gradient(#d9e5dc77,#d9e5dc00 64%)", "grove", "rain.webp"),
  winter: pictured("winter", "Winter", "الشتا", "dark", "#edf1eedc", "linear-gradient(#edf1ee77,#edf1ee00 64%)", "grove", "winter.webp"),
  nile: pictured("nile", "Nile evening", "ليل النيل", "light", "#131d2feb", "linear-gradient(#131d2f84,#131d2f00 64%)", "places", "nile.webp"),
  lavender: pictured("lavender", "Lavender hills", "تلال اللافندر", "dark", "#e1e8e1dc", "linear-gradient(#e1e8e177,#e1e8e100 64%)", "places", "lavender.webp"),
  cove: pictured("cove", "Quiet cove", "خليج هادي", "dark", "#deebeadc", "linear-gradient(#deebea77,#deebea00 64%)", "places", "cove.webp"),
  desert: pictured("desert", "Desert night", "ليل الصحرا", "light", "#101d2deb", "linear-gradient(#101d2d84,#101d2d00 64%)", "places", "desert.webp"),
};

// A session with its own settings keeps its own picture, beside the ones of the profiles.
const session = "session";
const listeners = new Set<() => void>();
let version = 0;

const isScene = (value: unknown): value is SceneId => typeof value === "string" && (sceneIds as readonly string[]).includes(value);
const isSynced = (value: unknown): value is Synced => value === "plain" || value === "morning" || value === "evening";
const box = (): Box => globalThis.localStorage;

export function syncedFor(id: SceneId): Synced {
  if (id === "plain") return "plain";
  return scenes[id].text === "light" ? "evening" : "morning";
}

export function sceneForTime(now: number): SceneId {
  const at = new Date(now);
  const minute = at.getHours() * 60 + at.getMinutes();
  if (minute < 300) return "evening";
  if (minute < 480) return "dawn";
  if (minute < 1020) return "morning";
  if (minute < 1200) return "sunset";
  return "evening";
}

export function readStore(store: Box = box()): Record<string, SceneChoice> {
  try {
    const raw = store.getItem(storeKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const next: Record<string, SceneChoice> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const item = value as Record<string, unknown>;
      if (!isScene(item.scene) || typeof item.follow !== "boolean" || !isSynced(item.synced)) continue;
      next[id] = { scene: item.scene, follow: item.follow, synced: item.synced };
    }
    return next;
  } catch {
    return {};
  }
}

function saveStore(all: Record<string, SceneChoice>, store: Box) {
  store.setItem(storeKey, JSON.stringify(all));
  version += 1;
  listeners.forEach((listen) => listen());
}

export const watchScenes = (listen: () => void) => {
  listeners.add(listen);
  return () => { listeners.delete(listen); };
};
export const scenesVersion = () => version;

const ownSettings = (data: Session) => data.clock?.settings ?? data.oneOff;
export const liveProfile = (data: Session) => ownSettings(data) ?? data.profile;

// A choice made with another background is not used: a newer one came from another device.
function lookFrom(background: Synced, now: number, ...choices: (SceneChoice | undefined)[]): Look {
  const kept = choices.find((choice) => choice?.synced === background);
  return kept ? { scene: kept.follow ? sceneForTime(now) : kept.scene, follow: kept.follow } : { scene: background, follow: false };
}

export function profileLook(profile: Painted, now: number, store: Box = box()): Look {
  return lookFrom(profile.background, now, readStore(store)[profile.id]);
}

export function liveLook(data: Session, now: number, store: Box = box()): Look {
  const all = readStore(store);
  const live = liveProfile(data);
  return lookFrom(live.background, now, ownSettings(data) ? all[session] : undefined, all[live.id]);
}

export function keepProfileLook(data: Session, id: string, look: Look, synced: Synced, store: Box = box()) {
  const all = readStore(store);
  // The running session keeps what it shows when only its profile changes.
  const own = ownSettings(data);
  if (own?.id === id && !all[session]) all[session] = all[id] ?? { scene: own.background, follow: false, synced: own.background };
  all[id] = { ...look, synced };
  saveStore(all, store);
}

export function keepSessionLook(look: Look, synced: Synced, store: Box = box()) {
  saveStore({ ...readStore(store), [session]: { ...look, synced } }, store);
}

// Drops the picture of a session that is over, and of profiles that changed elsewhere or are gone.
export function tidyScenes(data: Session & Pick<Data, "defaults" | "profiles">, store: Box = box()) {
  const all = readStore(store);
  const profiles = [data.profile, ...(data.defaults ? [data.defaults] : []), ...data.profiles];
  const kept = Object.entries(all).filter(([id, choice]) => id === session
    ? ownSettings(data) || data.breakProfile
    : profiles.find((profile) => profile.id === id)?.background === choice.synced);
  if (kept.length < Object.keys(all).length) saveStore(Object.fromEntries(kept), store);
}

// Paints a profile and, when a session runs with it, that session too.
export function paint(data: Data, id: string, look: Look, store: Box = box()): Partial<Data> {
  const old = [data.profile, data.defaults, ...data.profiles].find((profile) => profile?.id === id);
  const background = look.follow && old ? old.background : syncedFor(look.scene);
  const painted = <T extends Profile | undefined>(profile: T): T => profile?.id === id ? { ...profile, background } : profile;
  const all = readStore(store);
  if (liveProfile(data).id === id) delete all[session];
  all[id] = { ...look, synced: background };
  saveStore(all, store);
  return {
    profile: painted(data.profile),
    profiles: data.profiles.map(painted),
    ...(data.defaults ? { defaults: painted(data.defaults) } : {}),
    ...(data.oneOff ? { oneOff: painted(data.oneOff) } : {}),
    ...(data.clock?.settings ? { clock: { ...data.clock, settings: painted(data.clock.settings) } } : {}),
  };
}

export function sceneName(id: SceneId, locale: string) {
  return locale === "ar-EG" ? scenes[id].ar : scenes[id].en;
}

export function pageTheme(id: SceneId): "light" | "dark" | undefined {
  if (id === "plain") return undefined;
  return scenes[id].text === "light" ? "dark" : "light";
}
