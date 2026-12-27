import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicConfig } from "@/lib/supabase/config";

export async function proxy(request: NextRequest) {
  const options = publicConfig();
  if (!options) return NextResponse.next();
  let response = NextResponse.next({ request });
  const client = createServerClient(options.url, options.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(entries, headers) {
        for (const { name, value } of entries) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of entries) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });
  // Only renew the session here. Protected pages verify the user separately.
  await client.auth.getClaims().catch(() => null);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/today/:path*", "/sign-in"] };
