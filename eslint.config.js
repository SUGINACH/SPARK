// @ts-check
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Client bundles must never include the full engine (docs/product/02 §5.3, ADR-0003).
 * Client apps may import only @spark/engine-lite.
 */
const clientRestrictedImports = {
  "no-restricted-imports": [
    "error",
    {
      paths: [
        {
          name: "@spark/engine",
          message: "The full engine is server-only (ADR-0003). Use @spark/engine-lite or the API.",
        },
        {
          name: "@spark/templates",
          message:
            "Proposal documents are rendered by the server (ADR-0003). Fetch the document from the API.",
        },
        {
          name: "@spark/regulation",
          message:
            "The regulation pack is served by the API, not bundled (ADR-0003). Import @spark/regulation/formulas for formulas only.",
        },
      ],
      patterns: [
        {
          group: ["@spark/engine/*"],
          message: "The full engine is server-only (ADR-0003).",
        },
      ],
    },
  ],
};

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/storybook-static/**",
      "**/coverage/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "docs/product/verification/**",
      "**/src-tauri/target/**",
      "**/android/**",
      "**/ios/**",
      // generated from the OpenAPI document (B-09)
      "packages/api-client/src/generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      // Lesson from the prototype: undefined globals broke pages at runtime.
      "no-undef": "off", // handled by TypeScript for .ts files; enabled for .js below
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "always"],
      "prefer-const": "error",
    },
  },
  {
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    rules: { "no-undef": "error", "no-console": "off" },
  },
  {
    files: ["scripts/**", "tools/**", "apps/*/scripts/**"],
    rules: { "no-console": "off" },
  },
  {
    files: ["apps/web/**", "apps/desktop/**", "apps/mobile/**", "packages/ui/**", "packages/engine-lite/**"],
    languageOptions: { globals: { ...globals.browser } },
    rules: clientRestrictedImports,
  },
);
