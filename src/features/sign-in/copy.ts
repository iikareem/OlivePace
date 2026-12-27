import type { Locale, Theme } from "@/lib/preferences";

const english = {
  tagline: "Grow at your",
  emphasis: "own pace.",
  heading: "Sign in",
  introduction: "Use your email or Google account to continue.",
  email: "Email address",
  sendCode: "Send me a code",
  or: "or",
  google: "Continue with Google",
  unavailable: "Sign-in isn’t available in this preview.",
  themeLabel: "Appearance",
  themes: {
    system: "System",
    light: "Light",
    dark: "Dark",
  } satisfies Record<Theme, string>,
};

export const copy: Record<Locale, typeof english> = {
  en: english,
  "ar-EG": {
    tagline: "اتطوّر",
    emphasis: "على مهلك.",
    heading: "سجّل دخولك",
    introduction: "استخدم إيميلك أو حساب Google عشان تكمّل.",
    email: "الإيميل",
    sendCode: "ابعتلي كود",
    or: "أو",
    google: "كمّل بحساب Google",
    unavailable: "تسجيل الدخول مش متاح في النسخة دي.",
    themeLabel: "المظهر",
    themes: { system: "حسب الجهاز", light: "فاتح", dark: "غامق" },
  },
};
