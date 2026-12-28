import js from "@eslint/js";
import next from "@next/eslint-plugin-next";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import ts from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    ".next/**",
    "public/sw.js",
    "out/**",
    "next-env.d.ts",
    "coverage/**",
    ".olivepace/**",
    "src-tauri/target/**",
    "desktop/**/dist/**",
    "artifacts/**",
    "src-tauri/gen/**",
    "desktop/**/node_modules/**",
    ".venv/**",
    ".superpowers/**",
  ]),
  js.configs.recommended,
  ts.configs.recommended,
  reactHooks.configs.flat.recommended,
  next.configs["core-web-vitals"],
]);
