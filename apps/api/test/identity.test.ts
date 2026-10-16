import { describe, expect, it } from "vitest";
import { scryptSync } from "node:crypto";
import { IdentityService } from "../src/identity/service.js";
import type { Database } from "../src/database/database.js";
import {
  passwordHash,
  passwordMatches,
  encrypt,
  decrypt,
  secretDigest,
} from "../src/identity/crypto.js";
import { signupSchema, LEGAL_VERSION } from "../src/identity/model.js";
import { ConfigError, loadApiConfig } from "../src/config/app-config.js";
import { MailpitVerificationDelivery } from "../src/identity/delivery.js";

describe("identity cryptography and input boundaries", () => {
  it("reports the remaining throttle window rather than a fixed minute", async () => {
    const now = 1_000_000;
    const db = {
      pool: {
        query: async () => ({ rows: [{ attempts: 11, window_at: new Date(now - 120_000) }] }),
      },
    } as unknown as Database;
    const service = new IdentityService(db, "test-key", { send: async () => undefined }, () => now);
    await expect(service.throttle("login:test@example.com", 10)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      extensions: { reason: "AUTH_RATE_LIMIT", retryAfterSeconds: 780 },
    });
  });
  it("accepts original account passwords with binary salts without weakening cost checks", async () => {
    const salt = Buffer.alloc(16, 7);
    const key = scryptSync("original-password", salt, 64, {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 256 * 1024 * 1024,
    });
    const hash = `scrypt$17$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
    expect(await passwordMatches("original-password", hash)).toBe(true);
    expect(await passwordMatches("incorrect", hash)).toBe(false);
    expect(await passwordMatches("original-password", hash.replace("$17$", "$18$"))).toBe(false);
    expect(await passwordMatches("original-password", hash + "=")).toBe(false);
  }, 15_000);
  it("uses salted scrypt and rejects wrong passwords and invalid formats", async () => {
    const first = await passwordHash("long-password-2026");
    const second = await passwordHash("long-password-2026");
    expect(first).not.toBe(second);
    expect(first).not.toContain("long-password");
    expect(await passwordMatches("long-password-2026", first)).toBe(true);
    expect(await passwordMatches("incorrect", first)).toBe(false);
    expect(await passwordMatches("incorrect", "invalid")).toBe(false);
  }, 15_000);
  it("encrypts verification outbox and detects tampering", () => {
    const key = "a".repeat(64),
      message = { code: "123456", to: "user@example.com" };
    const value = encrypt(key, message);
    expect(value).not.toContain("123456");
    expect(decrypt(key, value)).toEqual(message);
    expect(() => decrypt("b".repeat(64), value)).toThrow();
    expect(secretDigest(key, "code")).not.toBe(secretDigest("b".repeat(64), "code"));
  });
  it("requires explicit versioned consents and forbids admin self-registration", () => {
    const body = {
      email: "user@example.com",
      password: "long-password-2026",
      name: "Test user",
      role: "candidate",
      language: "fr",
      termsVersion: LEGAL_VERSION,
      privacyVersion: LEGAL_VERSION,
      processingConsent: true,
    };
    expect(signupSchema.safeParse(body).success).toBe(true);
    expect(signupSchema.safeParse({ ...body, role: "admin" }).success).toBe(false);
    expect(signupSchema.safeParse({ ...body, processingConsent: false }).success).toBe(false);
    expect(signupSchema.safeParse({ ...body, termsVersion: "old" }).success).toBe(false);
    expect(signupSchema.safeParse({ ...body, password: "short" }).success).toBe(false);
  });
  it("requires a private key and refuses local delivery in production or to external URLs", () => {
    expect(() =>
      loadApiConfig({ DATABASE_PASSWORD_FILE: "/pw", AUTH_ENABLED: "true" }, () => "a".repeat(64)),
    ).toThrow(ConfigError);
    expect(() =>
      loadApiConfig(
        {
          DATABASE_PASSWORD_FILE: "/pw",
          AUTH_ENABLED: "true",
          AUTH_HMAC_KEY_FILE: "/key",
          NODE_ENV: "production",
        },
        () => "a".repeat(64),
      ),
    ).toThrow(/forbidden in production/);
    expect(() => new MailpitVerificationDelivery("https://external.example")).toThrow();
    expect(() => new MailpitVerificationDelivery("http://user:password@localhost:8025")).toThrow();
  });
});
