import { createStore, del, get, set, update } from "idb-keyval";
import { publicConfig } from "@/lib/supabase/config";
import { canStore, type Stored } from "./state";

const project = publicConfig()?.url ?? "unconfigured";
const marker = project + ":last-verified";
const key = (id: string) => project + ":account:" + id;
const db = createStore("olivepace-v1", "records");

export const cachedAccount = () => get<string>(marker, db);
export const rememberAccount = (id: string) => set(marker, id, db);
export const loadCache = (id: string) => get<Stored>(key(id), db);
export async function saveCache(record: Stored, previous?: Stored) {
  let saved = false;
  await update<Stored>(
    key(record.owner),
    (current) => {
      saved = canStore(current, previous, record);
      return saved ? record : current!;
    },
    db,
  );
  if (!saved) throw new Error("Newer local changes");
}
export const unbindAccount = (id: string) =>
  update<string | undefined>(marker, (current) => (current === id ? undefined : current), db);
export async function forgetAccount(id: string) {
  await unbindAccount(id);
  await del(key(id), db);
}
