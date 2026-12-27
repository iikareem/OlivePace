"use client";

import Image from "next/image";
import { useState } from "react";
import { ArrowRight, LockKeyhole, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { directionFor, preferenceCookies, type Preferences } from "@/lib/preferences";
import { AuthForm } from "./auth-form";
import { copy } from "./copy";
import { PreferencesBar } from "./preferences-bar";

function savePreference<K extends keyof Preferences>(
  key: K,
  value: Preferences[K],
) {
  // Only non-sensitive display choices are needed for the next server render.
  document.cookie = `${preferenceCookies[key]}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export function SignIn({ initialPreferences, connected, callbackFailed }: {
  initialPreferences: Preferences; connected: boolean; callbackFailed: boolean;
}) {
  const [locale, setLocale] = useState(initialPreferences.locale);
  const [theme, setTheme] = useState(initialPreferences.theme);
  const text = copy[locale];

  return (
    <div className="shell">
      <title>{`${text.heading} · OlivePace`}</title>
      <header className="flex flex-wrap items-center justify-between gap-1">
        <div
          className="wordmark flex items-center gap-1 font-semibold min-[360px]:gap-2"
          lang="en"
          dir="ltr"
        >
          <Image src="/olivepace.svg" alt="" width={38} height={38} />
          OlivePace
        </div>
        <PreferencesBar
          locale={locale}
          theme={theme}
          onLanguageChange={(next) => {
            setLocale(next);
            document.documentElement.lang = next;
            document.documentElement.dir = directionFor(next);
            savePreference("locale", next);
          }}
          onThemeChange={(next) => {
            setTheme(next);
            document.documentElement.dataset.theme = next;
            savePreference("theme", next);
          }}
        />
      </header>

      <main className="sign-in-layout">
        <div className="grove">
          <p className="tagline">
            {text.tagline} <em className="block">{text.emphasis}</em>
          </p>
        </div>
        <section className="sign-in-panel" aria-labelledby="sign-in-title">
          <h1 id="sign-in-title" className="text-[2rem] leading-tight font-semibold">
            {text.heading}
          </h1>
          <p className="mt-2 leading-relaxed text-secondary">{text.introduction}</p>

          {connected ? <AuthForm locale={locale} callbackFailed={callbackFailed}/> : <>
          <fieldset disabled aria-describedby="preview-note" className="mt-8">
            <label htmlFor="email" className="block text-sm font-semibold">
              {text.email}
            </label>
            <div className="relative mt-2" dir="ltr">
              <Mail
                className="absolute start-4 top-1/2 -translate-y-1/2 text-secondary"
                aria-hidden="true"
                size={19}
                strokeWidth={1.7}
              />
              <Input
                id="email"
                type="email"
                dir="ltr"
                autoComplete="off"
                placeholder="you@example.com"
                className="min-h-13 ps-12"
              />
            </div>
            <Button className="mt-4 min-h-13 w-full gap-3">
              {text.sendCode}
              <ArrowRight aria-hidden="true" size={19} className="rtl:rotate-180" />
            </Button>
            <div className="my-5 flex items-center gap-4 text-sm text-secondary">
              <span className="h-px flex-1 bg-line" />
              {text.or}
              <span className="h-px flex-1 bg-line" />
            </div>
            <Button variant="outline" className="min-h-13 w-full gap-3">
              <Image src="/google.png" width={20} height={20} alt="" unoptimized />
              {text.google}
            </Button>
          </fieldset>

          <p
            id="preview-note"
            className="mt-6 flex items-center justify-center gap-2 text-sm text-secondary"
          >
            <LockKeyhole size={15} aria-hidden="true" className="shrink-0" />
            {text.unavailable}
          </p>
          </>}
        </section>
      </main>
    </div>
  );
}
