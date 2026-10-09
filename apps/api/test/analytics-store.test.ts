import { describe, expect, it } from "vitest";
import { isFilteredSearch } from "../src/analytics/analytics.interceptor.js";
import { clientInfo } from "../src/analytics/analytics.store.js";
import { clientErrorSchema, TelemetryLimiter } from "../src/analytics/telemetry.controller.js";

describe("application cliente (en-têtes)", () => {
  it("plateforme et version contrôlées ; toute autre valeur est ignorée", () => {
    expect(
      clientInfo({ "x-choofcv-platform": "android", "x-choofcv-app-version": "1.0.0" }),
    ).toEqual({
      platform: "android",
      version: "1.0.0",
    });
    expect(
      clientInfo({ "x-choofcv-platform": "windows", "x-choofcv-app-version": "1.0; DROP" }),
    ).toEqual({
      platform: null,
      version: null,
    });
    expect(clientInfo({ "x-choofcv-platform": ["ios", "ios"] })).toEqual({
      platform: null,
      version: null,
    });
    expect(clientInfo({})).toEqual({ platform: null, version: null });
  });
});

describe("recherches comptées", () => {
  it("seulement avec un mot-clé ou un filtre (la pagination seule ne compte pas)", () => {
    expect(isFilteredSearch({})).toBe(false);
    expect(isFilteredSearch({ cursor: "x", limit: "20" })).toBe(false);
    expect(isFilteredSearch({ q: "" })).toBe(false);
    expect(isFilteredSearch({ q: "dev" })).toBe(true);
    expect(isFilteredSearch({ cityId: "id", cursor: "x" })).toBe(true);
  });
});

describe("signalements d'erreurs de l'application", () => {
  it("forme stricte et bornée", () => {
    expect(clientErrorSchema.safeParse({ name: "E", message: "m" }).success).toBe(true);
    expect(clientErrorSchema.safeParse({ name: "E", message: "m", other: 1 }).success).toBe(false);
    expect(clientErrorSchema.safeParse({ name: "E", message: "x".repeat(2001) }).success).toBe(
      false,
    );
    const context = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${String(i)}`, i]));
    expect(clientErrorSchema.safeParse({ name: "E", message: "m", context }).success).toBe(false);
    expect(
      clientErrorSchema.safeParse({ name: "E", message: "m", context: { nested: { a: 1 } } })
        .success,
    ).toBe(false);
  });

  it("débit limité par appareil et pour le processus, sur une minute glissante", () => {
    let now = 0;
    const limiter = new TelemetryLimiter(2, 3, () => now);
    expect([limiter.allow("a"), limiter.allow("a"), limiter.allow("a")]).toEqual([
      true,
      true,
      false,
    ]);
    expect(limiter.allow("b")).toBe(true);
    expect(limiter.allow("c")).toBe(false);
    now = 61_000;
    expect(limiter.allow("a")).toBe(true);
  });
});
