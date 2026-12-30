"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/lib/preferences";
import { watchUpdates, webStatus } from "./web-updates";

export function OfflineSupport({ locale }: { locale: Locale }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return webStatus("unsupported");
    let disposed = false;
    let stop: (() => void) | undefined;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (disposed) return;
        stop = watchUpdates(registration);
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "redundant" && !registration.active) setFailed(true);
        });
      })
      .catch(() => {
        if (!disposed) {
          setFailed(true);
          webStatus("unsupported");
        }
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);
  return failed ? (
    <p role="status" className="p-2 text-center text-sm">
      {locale === "en" ? "Offline startup is unavailable." : "فتح التطبيق من غير إنترنت مش متاح."}
    </p>
  ) : null;
}
