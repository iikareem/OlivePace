import { describe, expect, it } from "vitest";
import { directionFor, parsePreferences } from "./preferences";

describe("display preferences", () => {
  it.each([undefined, "", "toString", "invalid"])(
    "falls back to English and the system theme for %s",
    (invalid) => {
      expect(parsePreferences(invalid, invalid)).toEqual({
        locale: "en",
        theme: "system",
      });
    },
  );

  it.each(["system", "light", "dark"])("keeps %s with either language", (theme) => {
    for (const locale of ["en", "ar-EG"]) {
      expect(parsePreferences(locale, theme)).toEqual({ locale, theme });
    }
  });

  it("validates the two preferences independently", () => {
    expect(parsePreferences("ar-EG", "sepia")).toEqual({
      locale: "ar-EG",
      theme: "system",
    });
    expect(parsePreferences("unsupported", "dark")).toEqual({
      locale: "en",
      theme: "dark",
    });
  });

  it("mirrors Egyptian Arabic and restores English reading order", () => {
    expect(directionFor("ar-EG")).toBe("rtl");
    expect(directionFor("en")).toBe("ltr");
  });
});
