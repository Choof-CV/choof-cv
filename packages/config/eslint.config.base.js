// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

/**
 * Configuration ESLint de base partagée par tous les paquets du monorepo.
 * Volontairement neutre : aucun environnement (Node, navigateur, React Native)
 * n'est imposé ici ; chaque paquet ajoute les globales qui le concernent.
 */
export default defineConfig(
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/build/**", "**/coverage/**", "**/.turbo/**"],
  },
  js.configs.recommended,
  tseslint.configs.strict,
);
