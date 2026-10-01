import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SEAWEEDFS_TEST_IMAGE } from "./integration/seaweedfs.js";

describe("image S3 (SeaweedFS) des tests d'intégration", () => {
  it("est celle de compose.s3.yaml, épinglée par empreinte, jamais latest", () => {
    const compose = readFileSync(new URL("../../../compose.s3.yaml", import.meta.url), "utf8");
    const image = /^\s*image:\s*(\S+)\s*$/m.exec(compose)?.[1];
    expect(image).toBe(SEAWEEDFS_TEST_IMAGE);
    expect(SEAWEEDFS_TEST_IMAGE).toMatch(/@sha256:[0-9a-f]{64}$/);
    expect(SEAWEEDFS_TEST_IMAGE).not.toContain("latest");
  });
});
