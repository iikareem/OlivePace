import type { ReactNode } from "react";
import { directionFor } from "@/lib/preferences";
import { requestPreferences } from "@/lib/request-preferences";
import { OfflineSupport } from "@/features/sync/register";
import "./globals.css";

export const metadata = {
  applicationName: "OlivePace",
  icons: { icon: "/olivepace.svg", apple: "/apple-touch-icon.png" },
};
export const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f8f7" },
    { media: "(prefers-color-scheme: dark)", color: "#101816" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, theme } = await requestPreferences();
  return (
    <html lang={locale} dir={directionFor(locale)} data-theme={theme}>
      <body>
        <OfflineSupport locale={locale} />
        {children}
      </body>
    </html>
  );
}
