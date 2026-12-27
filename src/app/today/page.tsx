import { redirect } from "next/navigation";
import { requestPreferences } from "@/lib/request-preferences";
import { verifiedUser } from "@/lib/supabase/server";
import { Account } from "@/features/sync/account";

export default async function TodayPage() {
  const owner = await verifiedUser();
  if (!owner) redirect("/sign-in");
  return <Account owner={owner} preferences={await requestPreferences()} />;
}
