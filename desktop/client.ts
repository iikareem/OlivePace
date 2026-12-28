import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { desktopHost } from "../src/lib/desktop";

const projectKey = "olivepace:project:v1";
const projectUrl = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const publishable = /^sb_publishable_[A-Za-z0-9_-]{16,200}$/;

export function validateProject(url: string, key: string) {
  return projectUrl.test(url) && publishable.test(key);
}

export function publicConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (url && key && validateProject(url, key)) return { url, key };
  try {
    const project = JSON.parse(localStorage.getItem(projectKey) ?? "null");
    return project && validateProject(project.url, project.key) ? project : null;
  } catch {
    return null;
  }
}

export async function connectProject(url: string, key: string) {
  if (!validateProject(url, key)) return false;
  const reply = await fetch(url + "/auth/v1/settings", {
    headers: { apikey: key }, redirect: "error", signal: AbortSignal.timeout(12000),
  });
  if (!reply.ok || !(await reply.json())?.external) return false;
  localStorage.setItem(projectKey, JSON.stringify({ url, key }));
  return true;
}

let instance: SupabaseClient | undefined;
export function browserClient() {
  if (instance) return instance;
  const project = publicConfig();
  const host = desktopHost();
  if (!project || !host) throw new Error("Desktop project is not configured");
  instance = createClient(project.url, project.key, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      detectSessionInUrl: false,
      autoRefreshToken: true,
      storage: {
        getItem: (key) => host.read(key),
        setItem: (key, value) => host.write(key, value),
        removeItem: (key) => host.write(key, null),
      },
    },
  });
  return instance;
}
