import { cookies } from "next/headers";
import { parsePreferences, preferenceCookies } from "./preferences";

export async function requestPreferences() {
  const jar = await cookies();
  return parsePreferences(
    jar.get(preferenceCookies.locale)?.value,
    jar.get(preferenceCookies.theme)?.value,
    jar.get(preferenceCookies.palette)?.value,
  );
}
