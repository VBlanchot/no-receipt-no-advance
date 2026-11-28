// Quality gate: SonarJS rules + strict TypeScript, run locally instead of SonarQube.
// Thresholds are deliberate. Fix the code, never raise a limit to make a check pass.
import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import prettier from "eslint-config-prettier";
import sonarjs from "eslint-plugin-sonarjs";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    "node_modules/**",
    "coverage/**",
    ".next/**",
    "out/**",
    "build/**",
    "vendor/**",

    "playwright-report/**",
    "test-results/**",
    "report/**",
  ]),
  js.configs.recommended,
  ...nextVitals,
  ...tseslint.configs.strict,
  sonarjs.configs.recommended,
  {
    rules: {
      // Complexity: the review agents look for functions that do too much.
      "sonarjs/cognitive-complexity": ["error", 10],
      complexity: ["error", 10],
      "max-depth": ["error", 3],
      "max-params": ["error", 4],
      "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }],
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      // Duplication and dead code inside a file.
      "sonarjs/no-identical-functions": "error",
      "sonarjs/no-duplicate-string": ["error", { threshold: 3 }],
      "no-duplicate-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // Money is counted in sompi (bigint), never in floating KAS.
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='parseFloat']",
          message: "No floats for amounts: use bigint sompi.",
        },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: "error",
    },
  },
  {
    // Tests may repeat literals and be long.
    files: ["tests/**", "**/*.test.ts", "**/*.spec.ts"],
    rules: { "sonarjs/no-duplicate-string": "off", "max-lines-per-function": "off" },
  },
  prettier,
]);
