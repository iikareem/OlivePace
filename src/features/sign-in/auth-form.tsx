import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowRight, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { desktopHost, navigate } from "@/lib/desktop";
import { publicConfig } from "@/lib/supabase/config";
import { browserClient } from "@/lib/supabase/browser";
import type { Locale } from "@/lib/preferences";
import { copy } from "./copy";

type Problem = "send" | "code" | "google" | "network" | "limit";

export function AuthForm({ locale, callbackFailed }: { locale: Locale; callbackFailed: boolean }) {
  const text = copy[locale];
  const t = (en: string, ar: string) => (locale === "en" ? en : ar);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(callbackFailed ? "google" : null);
  const errors = {
    send: t(
      "We couldn’t send the code. Check your email address and retry.",
      "ماقدرناش نبعت الكود. راجع الإيميل وجرّب تاني.",
    ),
    code: t(
      "That code is incorrect or expired. Try again or request another.",
      "الكود غلط أو انتهت صلاحيته. جرّب تاني أو اطلب كود جديد.",
    ),
    google: t("Google sign-in didn’t complete. Try again.", "تسجيل الدخول بجوجل ماكملش. جرّب تاني."),
    network: t("Check your connection and try again.", "اتأكد من الإنترنت وجرّب تاني."),
    limit: t("Please wait before requesting another code.", "استنى شوية قبل ما تطلب كود تاني."),
  };
  useEffect(() => {
    if (!cooldown) return;
    const id = setTimeout(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  async function authenticate(method: "email" | "code" | "google") {
    if (busy || (method === "email" && cooldown)) return;
    setBusy(true);
    setProblem(null);
    try {
      const { auth } = browserClient();
      if (method === "google") {
        const host = desktopHost();
        const redirectTo = host ? await host.callback(publicConfig()!.url) : location.origin + "/auth/callback";
        const { data, error } = await auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo, skipBrowserRedirect: !!host },
        });
        if (error) setProblem("google");
        else if (host) {
          const code = await host.authorize(data.url);
          const result = await auth.exchangeCodeForSession(code, data.flowId ? { flowId: data.flowId } : undefined);
          if (result.error || !result.data.session) setProblem("google");
          else navigate("/today");
        }
      } else if (method === "email") {
        const { error } = await auth.signInWithOtp({ email: email.trim() });
        if (error) {
          setProblem(error.status === 429 ? "limit" : "send");
          if (error.status === 429) setCooldown(60);
          return;
        }
        setCooldown(60);
        setCode("");
        setSent(true);
      } else {
        const { data, error } = await auth.verifyOtp({ type: "email", email: email.trim(), token: code });
        if (error || !data.session) {
          setProblem("code");
          return;
        }
        navigate("/today");
      }
    } catch {
      setProblem(method === "google" ? "google" : "network");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void authenticate(sent ? "code" : "email");
      }}
    >
      <fieldset className="mt-8" disabled={busy}>
        {sent ? (
          <>
            <p className="mb-4 text-sm text-secondary">
              {t("Check your inbox for a six-digit code.", "شوف الإيميل وهتلاقي كود من ٦ أرقام.")}
            </p>
            <label htmlFor="otp" className="text-sm font-semibold">
              {t("Email code", "كود الإيميل")}
            </label>
            <Input
              id="otp"
              autoFocus
              className="mt-2 min-h-13 text-center tracking-[.35em]"
              dir="ltr"
              value={code}
              onChange={(e) =>
                setCode(
                  e.target.value
                    .replace(/[٠-٩]/g, (v) => String(v.charCodeAt(0) - 1632))
                    .replace(/\D/g, "")
                    .slice(0, 6),
                )
              }
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              pattern="[0-9]{6}"
            />
          </>
        ) : (
          <>
            <label htmlFor="email" className="block text-sm font-semibold">
              {text.email}
            </label>
            <div className="relative mt-2" dir="ltr">
              <Mail
                className="absolute start-4 top-1/2 -translate-y-1/2 text-secondary"
                aria-hidden
                size={19}
              />
              <Input
                id="email"
                type="email"
                dir="ltr"
                autoComplete="email"
                required
                maxLength={254}
                placeholder="you@example.com"
                className="min-h-13 ps-12"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </>
        )}
        {problem && (
          <p role="alert" className="mt-3 text-sm">
            {errors[problem]}
          </p>
        )}
        <Button
          type="submit"
          className="mt-4 min-h-13 w-full"
          disabled={sent ? code.length !== 6 : cooldown > 0}
        >
          {busy
            ? "…"
            : sent
              ? t("Verify code", "أكّد الكود")
              : cooldown
                ? text.sendCode + " (" + cooldown + ")"
                : text.sendCode}
          <ArrowRight aria-hidden size={18} className="rtl:rotate-180" />
        </Button>
        {sent && (
          <div className="mt-3 flex flex-wrap justify-between">
            <Button
              variant="ghost"
              onClick={() => {
                setSent(false);
                setCode("");
                setProblem(null);
              }}
            >
              {t("Change email", "غيّر الإيميل")}
            </Button>
            <Button variant="ghost" disabled={!!cooldown} onClick={() => void authenticate("email")}>
              {t("Resend", "ابعت تاني")} {cooldown > 0 && <bdi>({cooldown})</bdi>}
            </Button>
          </div>
        )}
        <div className="my-5 flex items-center gap-4 text-sm text-secondary">
          <span className="h-px flex-1 bg-line" />
          {text.or}
          <span className="h-px flex-1 bg-line" />
        </div>
        <Button
          variant="outline"
          className="min-h-13 w-full gap-3"
          onClick={() => void authenticate("google")}
        >
          <Image src="/google.png" width={20} height={20} alt="" unoptimized />
          {text.google}
        </Button>
      </fieldset>
    </form>
  );
}
