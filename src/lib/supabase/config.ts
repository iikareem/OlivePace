// Public client configuration only. Never accept a service-role key.
export function publicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key?.startsWith("sb_publishable_")) return null;
  try {
    const parsed = new URL(url);
    const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if (
      parsed.username ||
      parsed.password ||
      parsed.hostname.endsWith(".invalid") ||
      (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:"))
    )
      return null;
    return { url: parsed.origin, key };
  } catch {
    return null;
  }
}
