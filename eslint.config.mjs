import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    settings: {
      next: { rootDir: "apps/web" },
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    "**/.next/**",
    "**/out/**",
    "**/build/**",
    "**/next-env.d.ts",
    "**/playwright-report/**",
    "**/test-results/**",
    // fumadocs-mdx output, regenerated on every docs build and gitignored.
    "**/.source/**",
    "**/coverage/**",
    "docs-site/.next/**",
    "docs-site/out/**",
    "docs-site/.source/**",
    // Other checkouts (Claude Code worktrees) live here; each lints itself.
    ".claude/**",
  ]),
  {
    rules: {
      // Value imports of zod go through @/lib/zod, which sets jitless (CSP, no eval).
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "zod",
              allowTypeImports: true,
              message: 'Import { z } from "@/lib/zod": it turns off zod\'s eval-based JIT.',
            },
          ],
          patterns: [
            {
              group: ["zod/*"],
              allowTypeImports: true,
              message: 'Import { z } from "@/lib/zod": it turns off zod\'s eval-based JIT.',
            },
          ],
        },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      // A leading underscore marks a parameter an interface makes us accept but
      // this implementation ignores (the mock and stub adapters).
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "import/order": [
        "warn",
        {
          groups: [
            "builtin",
            "external",
            "internal",
            ["parent", "sibling"],
            "index",
            "type",
          ],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],
    },
  },
  // E2E specs take test and expect from ./fixtures (it fails a test on a CSP violation, #11). A later
  // no-restricted-imports replaces the global one, so the zod options are repeated here.
  {
    files: ["apps/web/e2e/**/*.ts"],
    ignores: ["apps/web/e2e/fixtures.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              allowTypeImports: true,
              message: 'Import { test, expect } from "./fixtures" in e2e: it fails a test on any CSP violation.',
            },
            {
              name: "zod",
              allowTypeImports: true,
              message: 'Import { z } from "@/lib/zod": it turns off zod\'s eval-based JIT.',
            },
          ],
          patterns: [
            {
              group: ["zod/*"],
              allowTypeImports: true,
              message: 'Import { z } from "@/lib/zod": it turns off zod\'s eval-based JIT.',
            },
          ],
        },
      ],
    },
  },
  // The workspace packages know nothing of the app (boundary.test.ts in each also checks the files).
  {
    files: ["packages/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          // The zod options are repeated: this block replaces the global one (#74). Each package parses through its own ./lib/zod.
          paths: [
            {
              name: "zod",
              allowTypeImports: true,
              message: 'Import { z } from the package\'s own "lib/zod": it turns off zod\'s eval-based JIT.',
            },
          ],
          patterns: [
            { group: ["@/*", "@alter-ego/web", "@alter-ego/web/*"], message: "A workspace package never imports the app." },
            {
              group: ["zod/*"],
              allowTypeImports: true,
              message: 'Import { z } from the package\'s own "lib/zod": it turns off zod\'s eval-based JIT.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ["apps/web/src/lib/zod.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    // A package wrapper may import zod, but still never the app.
    files: ["packages/modules/*/src/lib/zod.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["@/*", "@alter-ego/web", "@alter-ego/web/*"], message: "A workspace package never imports the app." }] },
      ],
    },
  },
]);

export default eslintConfig;
