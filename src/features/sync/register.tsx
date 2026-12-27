"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/lib/preferences";

export function OfflineSupport({ locale }: { locale: Locale }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // A waiting update takes over after all tabs close. Do not reload an active timer.
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "redundant" && !registration.active) setFailed(true);
        });
      })
      .catch(() => setFailed(true));
  }, []);
  return failed ? (
    <p role="status" className="p-2 text-center text-sm">
      {locale === "en" ? "Offline startup is unavailable." : "فتح التطبيق من غير إنترنت مش متاح."}
    </p>
  ) : null;
}
