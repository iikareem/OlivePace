import { knows, withState } from "./states";
import { fixture } from "./fixture";
import type { View } from "@/features/sync/controller";
import type { Data } from "@/features/workspace/model";

// Stands in for sync/controller.ts and sync/cache.ts under the real Account: it shows the
// state the harness asks for and keeps changes in the page.
export type { Status, View } from "@/features/sync/controller";
const statuses = ["loading", "syncing", "offline", "migration", "error", "expired", "storage", "invalid", "rejected"] as const;
const owner = "77777777-7777-4777-8777-777777777777";
const device = "99999999-9999-4999-8999-999999999999";
const query = new URLSearchParams(location.hash.slice(1));
const states = query.get("state")?.split(",").filter(Boolean) ?? [];
const clash = states.find((state) => state.endsWith("Clash"));

let base: Data;
let view: View;
function begin() {
  const plain = { ...fixture(query.get("lang") === "ar" ? "ar-EG" : "en"), theme: query.get("theme") === "dark" ? "dark" as const : "light" as const };
  const data = withState(plain, states.filter(knows));
  base = clash ? withState(data, [`${clash}Base`]) : data;
  const status = statuses.find((state) => states.includes(state)) ?? "synced";
  view = { status, device, pending: states.includes("waiting"), data: states.includes("blank") ? undefined : clash ? withState(base, [`${clash}Here`]) : base };
  if (clash) view = { ...view, status: "conflict", pending: true, remote: { owner, revision: 2, record: withState(base, [`${clash}There`]), serverMs: Date.now() } as View["remote"] };
}

export class AccountSync {
  constructor(_owner: string, private render: (view: View) => void) {}
  private show(change: Partial<View>) {
    view = { ...view, ...change };
    window.harness.view = view;
    window.harness.data = () => view.data;
    this.render(view);
  }
  start() {
    begin();
    window.harness.sync = (change) => this.show(change);
    this.show({});
    return Promise.resolve();
  }
  update = (patch: Partial<Data>, replace = false) => this.show({ data: replace ? patch as Data : { ...view.data!, ...patch } });
  retry = () => { window.harness.calls.push(["retry"]); return Promise.resolve(); };
  resolve = (choice: string) => {
    window.harness.calls.push(["resolve", choice]);
    this.show({ status: "synced", pending: false, data: choice === "local" ? view.data : view.remote!.record!, remote: undefined });
  };
  flush = () => Promise.resolve();
  canUpdate = () => !window.harness.unsent && view.status === "synced" && !view.pending && !view.data?.clock;
  stop = (leaving?: boolean) => { if (leaving) window.harness.calls.push(["stop"]); return Promise.resolve(); };
}

export const cachedAccount = () => Promise.resolve(owner);
export const loadCache = () => Promise.resolve(clash ? { base, queue: [{}] } : { queue: window.harness.unsent ? [{}] : [] });
export const forgetAccount = () => window.harness.answer === "keeps" ? Promise.reject(new Error("Kept")) : (localStorage.setItem("forgot", "1"), Promise.resolve());
