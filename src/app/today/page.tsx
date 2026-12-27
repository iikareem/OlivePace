import { redirect } from "next/navigation";

export default function TodayPage() {
  // No session can be verified until M1.2. Never trust a client-side flag.
  redirect("/sign-in");
}
