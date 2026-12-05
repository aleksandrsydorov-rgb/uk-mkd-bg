import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Local diagnostic / stand build artifacts (must not enter lint scope):
    ".next-*/**",
    ".pdf-inspect/**",
    ".pdf-pages/**",
    "tmp/**",
    "tmp-*/**",
    "tmp-*.log",
    "tmp-*.json",
    "tmp-*.mjs",
    "tmp-*.sql",
    "tmp-*.txt",
    "scripts/_*/**",
    "scripts/_*.mjs",
    // Packaged distribution copies (not product source; lint the repo originals instead):
    "distribution/**",
  ]),
]);

export default eslintConfig;
