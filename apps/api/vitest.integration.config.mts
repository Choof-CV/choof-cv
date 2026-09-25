import { defineConfig } from "vitest/config";

// Tests d'intégration avec Testcontainers : nécessitent Docker (Ubuntu/WSL en local, runner Ubuntu en CI).
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/integration/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    env: {
      // Pas de conteneur Ryuk (image supplémentaire) : chaque test arrête explicitement ses conteneurs.
      TESTCONTAINERS_RYUK_DISABLED: "true",
    },
  },
});
