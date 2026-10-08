import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAILPIT_TEST_IMAGE } from "./integration/mailpit.js";

describe("image Mailpit des tests d'intégration", () => {
  it("est celle de compose.mailpit.yaml, épinglée par empreinte, jamais latest", () => {
    const compose = readFileSync(new URL("../../../compose.mailpit.yaml", import.meta.url), "utf8");
    const image = /^\s*image:\s*(\S+)\s*$/m.exec(compose)?.[1];
    expect(image).toBe(MAILPIT_TEST_IMAGE);
    expect(MAILPIT_TEST_IMAGE).toMatch(/@sha256:[0-9a-f]{64}$/);
    expect(MAILPIT_TEST_IMAGE).not.toContain("latest");
  });
});
