/** Type-aware policy covers repository scripts and every future workspace source. */
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";
import eslintComments from "@eslint-community/eslint-plugin-eslint-comments";
import eslintConfigPrettier from "eslint-config-prettier";
import { createRequire } from "node:module";
import type { ESLint } from "eslint";

/**
 * The API Extractor lint plugin, loaded as a runtime value. Its published
 * declarations import a path of @typescript-eslint/utils that the package's
 * exports map does not expose, so a static import fails strict type checking.
 * Requiring it as unknown and checking the plugin shape keeps the config
 * typed without skipping library checks.
 */
function loadApiExtractorPlugin(): ESLint.Plugin {
  const plugin: unknown = createRequire(import.meta.url)(
    "@api-extractor-tools/eslint-plugin",
  );
  if (
    typeof plugin !== "object" ||
    plugin === null ||
    !("rules" in plugin) ||
    typeof plugin.rules !== "object" ||
    plugin.rules === null
  ) {
    throw new Error("@api-extractor-tools/eslint-plugin did not load a plugin");
  }
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- The shape check above establishes a rules object; ESLint validates each rule when it loads the config.
  return plugin as ESLint.Plugin;
}

const apiExtractor = loadApiExtractorPlugin();

export default defineConfig(
  {
    // Build products and isolated fixtures are not maintained TypeScript sources.
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/temp/**",
      ".tmp/**",
      ".pnpm-store/**",
      ".cache/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    // Flat config uses ESLint's native unused-directive check; the plugin rule
    // remains enabled for consumers using its legacy verification path.
    linterOptions: { reportUnusedDisableDirectives: "error" },
    plugins: { "@eslint-community/eslint-comments": eslintComments },
    rules: {
      "@eslint-community/eslint-comments/require-description": "error",
      "@eslint-community/eslint-comments/no-unused-disable": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Package sources are where public API is written. These rules mirror the
    // API Extractor messages that the shared base turns into errors, so authors
    // see a missing release tag or a forgotten export while editing instead of
    // when the report runs. The report remains the authority; this is early
    // feedback, and every rule is an error so the two never disagree on intent.
    files: ["packages/*/src/**/*.{ts,tsx,mts,cts}"],
    plugins: { "@api-extractor-tools": apiExtractor },
    rules: {
      "@api-extractor-tools/missing-release-tag": [
        "error",
        { severity: "error" },
      ],
      "@api-extractor-tools/extra-release-tag": [
        "error",
        { severity: "error" },
      ],
      "@api-extractor-tools/forgotten-export": ["error", { severity: "error" }],
      "@api-extractor-tools/incompatible-release-tags": [
        "error",
        { severity: "error" },
      ],
      "@api-extractor-tools/public-on-private-member": [
        "error",
        { severity: "error" },
      ],
      "@api-extractor-tools/public-on-non-exported": [
        "error",
        { severity: "error" },
      ],
      "@api-extractor-tools/override-keyword": "error",
      "@api-extractor-tools/package-documentation": "error",
      "@api-extractor-tools/valid-enum-type": [
        "error",
        { requireOnExported: true },
      ],
    },
  },
  {
    files: ["**/*.{js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Program",
          message: "Maintained executable logic must be TypeScript.",
        },
      ],
    },
  },
  eslintConfigPrettier,
);
