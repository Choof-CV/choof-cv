import { defineConfig } from "vitest/config";

// Tests unitaires et API (sans Docker) : exécutés par `pnpm test` en local et en CI.
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    exclude: ["test/integration/**"],
    setupFiles: ["./test/setup.ts"],
    // Premier chargement de NestJS / Swagger lent sur le disque Windows : délai des hooks relevé.
    hookTimeout: 30_000,
  },
});
