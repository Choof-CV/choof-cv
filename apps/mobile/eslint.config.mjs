// @ts-check
import base from "@choofcv/config/eslint";
import { defineConfig } from "eslint/config";
import globals from "globals";

// Application mobile Expo (TypeScript / TSX). Aucune règle React / React Native supplémentaire : elle exigerait
// de nouvelles dépendances (licences à valider).
export default defineConfig({ ignores: [".expo/**", "android/**", "ios/**"] }, base, {
  languageOptions: { globals: { ...globals.node } },
});
