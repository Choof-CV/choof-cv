// @ts-check
import base from "@choofcv/config/eslint";
import { defineConfig } from "eslint/config";
import globals from "globals";

// Fichiers de la racine uniquement ; chaque paquet de apps/* et packages/* a sa propre configuration.
export default defineConfig(
  { ignores: ["apps/**", "packages/**", "**/.local/**", ".pnpm-store/**"] },
  base,
  {
    languageOptions: { globals: { ...globals.node } },
  },
);
