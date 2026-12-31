import { defineConfig } from "vitest/config";
import { locate, mac } from "./resolve.ts";

export default defineConfig({
  root: mac,
  plugins: [{
    name: "mac-shared",
    enforce: "pre",
    resolveId: (id, importer) => locate(id, importer?.split("?")[0]),
  }],
  // The ending keeps these out of the root test run, which has no such resolver.
  test: { include: ["**/*.test.mac.ts"], exclude: ["dist/**"] },
});
