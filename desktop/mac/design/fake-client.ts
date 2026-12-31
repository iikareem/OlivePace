// Stands in for desktop/client.ts. No screen of the harness or its tests reaches a server.
type Reply = { data: Record<string, unknown>; error: { status?: number } | null };
// Read once, because the pages keep their own address in the hash later on.
const query = new URLSearchParams(location.hash.slice(1));
const never = () => new Promise<never>(() => undefined);
const asked = () => query.get("state")?.split(",") ?? [];
const has = (state: string) => (window.harness.answer ? window.harness.answer === state : asked().includes(state));
// Kept across the reload that follows a sign-in.
const note = (...call: unknown[]) => localStorage.setItem("asked", JSON.stringify([...JSON.parse(localStorage.getItem("asked") ?? "[]"), call]));
const reply = (error?: number): Reply => ({ data: { session: error ? null : {}, url: "https://example.test/google" }, error: error ? { status: error } : null });

export const publicConfig = () => ({ url: "https://abcdefghijklmnopqrst.supabase.co", key: "sb_publishable_harness_only_key" });
export async function connectProject(url: string, key: string) {
  note("connect", url, key);
  if (has("checking")) return never();
  return !has("refused");
}
export const browserClient = () => ({
  auth: {
    signInWithOtp: async ({ email }: { email: string }) => {
      note("otp", email);
      if (has("sending")) return never();
      if (has("unplugged")) throw new Error("Network");
      return reply(has("limit") ? 429 : has("failed") ? 422 : undefined);
    },
    verifyOtp: async (code: unknown) => {
      note("verify", code);
      return reply(has("wrong") ? 403 : undefined);
    },
    signInWithOAuth: async () => {
      note("google");
      if (has("browser")) return never();
      return reply(has("cancelled") ? 400 : undefined);
    },
    exchangeCodeForSession: async (code: string) => {
      note("exchange", code);
      return reply();
    },
    signOut: async (options: unknown) => {
      note("signout", options);
      return { error: has("stuck") ? { status: 500 } : null };
    },
  },
  rpc: async (name: string, values: unknown) => {
    note(name, values);
    return { data: !has("stuck"), error: null };
  },
});
