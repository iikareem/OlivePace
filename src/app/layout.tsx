import type { ReactNode } from "react";
import { directionFor } from "@/lib/preferences";
import { requestPreferences } from "@/lib/request-preferences";
import "./globals.css";

export const metadata = { icons: { icon: "/olivepace.svg" } };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, theme } = await requestPreferences();
  return (
    <html lang={locale} dir={directionFor(locale)} data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
