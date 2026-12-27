import { redirect } from "next/navigation";
import { serverClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code");
  const client = await serverClient(true);
  if (code && client) {
    const result = await client.auth.exchangeCodeForSession(code).catch(() => null);
    if (result?.data.session && !result.error) redirect("/today");
  }
  redirect("/sign-in?error=callback");
}
