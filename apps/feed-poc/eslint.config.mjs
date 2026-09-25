// @ts-check
import base from "@choofcv/config/eslint";
import { defineConfig } from "eslint/config";
import globals from "globals";

// POC feed (branche poc/feed-perf) : outils Node, contrat de mesure et application Expo (TypeScript / TSX).
// Aucune règle React / React Native supplémentaire : elle exigerait de nouvelles dépendances (licences à valider).
export default defineConfig({ ignores: [".expo/**"] }, base, {
  languageOptions: { globals: { ...globals.node } },
});
