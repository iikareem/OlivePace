import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Data } from "@/features/workspace/model";
import type { Preferences } from "@/lib/preferences";
import { MacWorkspace } from "./shell";

// Only in debug builds and in the build that measures memory, see build.mjs. Changes are
// kept in the web view, so that the page can be unloaded and come back like the real one.
const key = "olivepace:sample";

export async function sampleData(locale: string) {
  return JSON.parse(localStorage.getItem(key) ?? await invoke<string>("mac_fixture", { locale })) as Data;
}

export function SampleApp({ data, preferences }: { data: Data; preferences: Preferences }) {
  const [record, set] = useState(data);
  useEffect(() => { localStorage.setItem(key, JSON.stringify(record)); }, [record]);
  return (
    <MacWorkspace
      device="99999999-9999-4999-8999-999999999999"
      data={record}
      preferences={preferences}
      autoUpdates={false}
      onChange={(patch, replace) => set((now) => replace ? (patch as Data) : { ...now, ...patch })}
      sync={{ status: "synced", pending: false, message: "", retry: () => undefined }}
      exit={() => undefined}
      canDelete={false}
    />
  );
}
