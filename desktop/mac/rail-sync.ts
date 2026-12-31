import type { Status } from "@/features/sync/controller";

export type RailSync = "synced" | "syncing" | "offline" | "attention";
const kinds: Record<Status, RailSync> = {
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

// Asking again can help with these. The others wait for the person or for the sync itself.
export const canRetry = (status: Status) => ["error", "storage", "offline", "rejected", "migration"].includes(status);

export function railSync(status: Status) {
  return kinds[status];
}
