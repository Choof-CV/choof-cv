import base from "@choofcv/config/eslint";
import { defineConfig } from "eslint/config";
import globals from "globals";

export default defineConfig(base, {
  languageOptions: { globals: { ...globals.browser, ...globals.node } },
});
