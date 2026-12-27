import { createBrowserClient } from "@supabase/ssr";
import { publicConfig } from "./config";

export function browserClient() {
  const options = publicConfig();
  if (!options) throw new Error("Supabase configuration missing");
  return createBrowserClient(options.url, options.key, {
    auth: { flowType: "pkce", detectSessionInUrl: false },
  });
}
