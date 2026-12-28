import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { palettes, parsePreferences } from "./preferences";

const sheet = readFileSync(new URL("../app/palettes.css", import.meta.url), "utf8");

function luminance(hex: string) {
  const [r, g, b] = hex.match(/[\da-f]{2}/gi)!.map((v) => {
    const n = parseInt(v, 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return r! * 0.2126 + g! * 0.7152 + b! * 0.0722;
}

it.each(palettes)("checks %s swatch, mode persistence and WCAG text contrast", (palette) => {
  for (const theme of ["light", "dark", "system"]) {
    expect(parsePreferences("ar-EG", theme, palette)).toEqual({ locale: "ar-EG", palette, theme });
  }
  const swatch = sheet.split(`[data-palette="${palette}"] {`)[1]!.split("}")[0]!;
  const status = sheet.slice(sheet.lastIndexOf(":root {"));
  for (const mode of [1, 2]) {
    const colors = Object.fromEntries(
      [...(swatch + status).matchAll(/--color-([\w-]+): light-dark\((#\w+), (#\w+)\)/g)]
        .map(([, name, light, dark]) => [name, luminance(mode === 1 ? light! : dark!)]),
    );
    function check(fg: string, bg: string) {
      const a = colors[fg]!, b = colors[bg]!;
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${palette} ${mode} ${fg}/${bg}`)
        .toBeGreaterThanOrEqual(4.5);
    }
    for (const bg of ["canvas", "surface", "tint", "selected"]) {
      for (const fg of ["ink", "secondary", "primary", "success", "warning", "danger"]) check(fg, bg);
    }
    check("on-primary", "primary");
  }
});

it("ignores unknown palette values without resetting the mode", () => {
  expect(parsePreferences("ar-EG", "dark", "constructor")).toEqual({ locale: "ar-EG", theme: "dark" });
});
