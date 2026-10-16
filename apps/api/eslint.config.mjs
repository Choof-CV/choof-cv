// @ts-check
import base from "@choofcv/config/eslint";
import { defineConfig } from "eslint/config";
import globals from "globals";

export default defineConfig(
  base,
  { files: ["public/**/*.js"], languageOptions: { globals: globals.browser } },
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      // Les modules NestJS sont des classes vides portées par un décorateur.
      "@typescript-eslint/no-extraneous-class": ["error", { allowWithDecorator: true }],
    },
  },
);
