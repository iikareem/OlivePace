import { expect, it } from "vitest";
import type { Status } from "@/features/sync/controller";
import { railSync, type RailSync } from "./rail-sync";

const cases: Record<Status, RailSync> = {
  synced: "synced",
  syncing: "syncing",
  loading: "syncing",
  offline: "offline",
  error: "attention",
  storage: "attention",
  migration: "attention",
  invalid: "attention",
  rejected: "attention",
  conflict: "attention",
  expired: "attention",
};

it("maps every sync status to the rail footer state", () => {
  for (const [status, kind] of Object.entries(cases)) expect(railSync(status as Status)).toBe(kind);
});
