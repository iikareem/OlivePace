import { describe, expect, it, vi } from "vitest";
import { canReplaceWorkspace, clientsReady, type UpdateClient } from "../../src/lib/update-safety";

const clear = { status: "synced", pending: false, data: { clock: null } };

describe("web and desktop update guards", () => {
  it("requires a saved, idle workspace, including during pause and breaks", () => {
    expect(canReplaceWorkspace(clear, false)).toBe(true);
    expect(canReplaceWorkspace(clear, true)).toBe(false);
    expect(canReplaceWorkspace({ ...clear, pending: true }, false)).toBe(false);
    for (const clock of [{ since: 1 }, { since: null }, { phase: "break" }]) {
      expect(canReplaceWorkspace({ ...clear, data: { clock } }, false)).toBe(false);
    }
    for (const status of ["loading", "syncing", "conflict", "storage", "rejected", "offline", "expired", "invalid", "migration", "error"]) {
      expect(canReplaceWorkspace({ ...clear, status }, false)).toBe(false);
    }
  });

  function tab(id: string, answer?: boolean): UpdateClient {
    return {
      id,
      postMessage: (message, ports) => {
        expect(message.type).toBe("olivepace:can-update");
        const port = ports[0]!;
        if (answer !== undefined) port.postMessage(answer);
        port.close();
      },
    };
  }

  it("requires all open tabs to answer, with no late arrivals", async () => {
    const a = tab("a", true);
    expect(await clientsReady(async () => [a, tab("b", true)])).toBe(true);
    expect(await clientsReady(async () => [a, tab("b", false)])).toBe(false);
    const changed = vi.fn().mockResolvedValueOnce([a]).mockResolvedValueOnce([a, tab("late", true)]);
    expect(await clientsReady(changed)).toBe(false);
    expect(await clientsReady(async () => [tab("old")], 20)).toBe(false);
    expect(await clientsReady(async () => [])).toBe(false);
  });
});
