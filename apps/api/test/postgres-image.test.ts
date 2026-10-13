import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POSTGRES_TEST_IMAGE } from "./integration/postgres-image.js";

describe("image PostgreSQL des tests d'intégration", () => {
  it("est celle de compose.yaml, épinglée par empreinte, jamais latest", () => {
    const compose = readFileSync(new URL("../../../compose.yaml", import.meta.url), "utf8");
    const image = /^\s*image:\s*(\S+)\s*$/m.exec(compose)?.[1];
    expect(image).toBe(POSTGRES_TEST_IMAGE);
    expect(POSTGRES_TEST_IMAGE).toMatch(/@sha256:[0-9a-f]{64}$/);
    expect(POSTGRES_TEST_IMAGE).not.toContain("latest");
  });

  it("est aussi celle des outils clients de sauvegarde (scripts/pg-client-docker.sh)", () => {
    const script = readFileSync(new URL("../scripts/pg-client-docker.sh", import.meta.url), "utf8");
    expect(script).toContain(POSTGRES_TEST_IMAGE);
  });
});
