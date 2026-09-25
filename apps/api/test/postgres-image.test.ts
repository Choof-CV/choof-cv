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
});
