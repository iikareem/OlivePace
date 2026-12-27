import { SignIn } from "@/features/sign-in/sign-in";
import { requestPreferences } from "@/lib/request-preferences";

export default async function SignInPage() {
  return <SignIn initialPreferences={await requestPreferences()} />;
}
