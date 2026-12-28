import { appearanceBoot } from "@/lib/appearance";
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
    { media: "(prefers-color-scheme: light)", color: "#f6f8f2" },
    { media: "(prefers-color-scheme: dark)", color: "#141811" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, theme, palette = "olive" } = await requestPreferences();
  return (
    <html lang={locale} dir={directionFor(locale)} data-theme={theme} data-palette={palette} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBoot }} />
      </head>
      <body>
        <OfflineSupport locale={locale} />
        {children}
      </body>
    </html>
  );
}
