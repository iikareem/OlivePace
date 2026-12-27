import { SignIn } from "@/features/sign-in/sign-in";
import { requestPreferences } from "@/lib/request-preferences";

import { redirect } from "next/navigation";
import { publicConfig } from "@/lib/supabase/config";
import { verifiedUser } from "@/lib/supabase/server";

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<{error?: string}>;
}) {
  if(await verifiedUser())redirect("/today");
  return <SignIn initialPreferences={await requestPreferences()} connected={!!publicConfig()}
    callbackFailed={(await searchParams).error==="callback"} />;
}
