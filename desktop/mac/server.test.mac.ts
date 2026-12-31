import { afterEach, beforeEach, expect, it, vi } from "vitest";

const official = { url: "https://abcdefghijklmnopqrst.supabase.co", key: "sb_publishable_official" };
const saved = new Map<string, string>();
const load = async (built: { url: string; key: string }) => {
  vi.stubGlobal("OLIVEPACE_SERVER", built);
  vi.resetModules();
  return import("./server");
};

beforeEach(() => {
  saved.clear();
  vi.stubGlobal("location", { reload: vi.fn() });
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, removeItem: (key: string) => saved.delete(key) });
});
afterEach(() => vi.unstubAllGlobals());

it("uses the server an official build brings along", async () => {
  const { usesOwnServer } = await load(official);
  expect([globalThis.olivepaceServer, usesOwnServer()]).toEqual([official, false]);
});

it("steps aside for a person’s own server and comes back when they leave it", async () => {
  saved.set("olivepace:project:v1", "{}");
  const { usesOwnServer, leaveOwnServer } = await load(official);
  // client.ts then reads the saved project.
  expect([globalThis.olivepaceServer, usesOwnServer()]).toEqual([{ url: "", key: "" }, true]);
  leaveOwnServer();
  expect([saved.size, vi.mocked(location.reload).mock.calls.length]).toEqual([0, 1]);
});

it("has nothing to go back to in a build without a server", async () => {
  saved.set("olivepace:project:v1", "{}");
  const { usesOwnServer } = await load({ url: "", key: "" });
  expect(usesOwnServer()).toBe(false);
});
