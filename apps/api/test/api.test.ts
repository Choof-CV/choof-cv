import { Body, Controller, Get, Post } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { ZodValidationPipe } from "../src/common/validation/zod-validation.pipe.js";
import { createTestApp, LogCapture } from "./helpers.js";

// Contrôleurs de test uniquement (non livrés) : l'API du LOT 03 n'a aucune route métier.
const sampleSchema = z.object({ name: z.string().min(1), count: z.number().int() });

@Controller("test-validation")
class ValidationTestController {
  @Post()
  create(@Body(new ZodValidationPipe(sampleSchema)) body: z.output<typeof sampleSchema>) {
    return body;
  }
}

@Controller("test-failure")
class FailureTestController {
  @Get()
  fail(): never {
    throw new Error("secret-interne-ne-doit-pas-sortir");
  }
}

const PROBLEM_JSON = /^application\/problem\+json/;

describe("API — base disponible", () => {
  let app: NestExpressApplication;
  const logs = new LogCapture();

  beforeAll(async () => {
    app = await createTestApp({
      databaseUp: true,
      controllers: [ValidationTestController, FailureTestController],
      logs,
    });
  });
  afterAll(async () => {
    await app.close();
  });

  it("GET /health : 200, base disponible, hors versionnement", async () => {
    const response = await request(app.getHttpServer()).get("/health").expect(200);
    expect(response.body).toEqual({ status: "ok", checks: { database: "up" } });
    expect(response.headers["content-type"]).toMatch(/^application\/json/);
  });

  it("GET /v1/health : 404 (la santé n'est pas versionnée)", async () => {
    await request(app.getHttpServer()).get("/v1/health").expect(404);
  });

  it("route inconnue : 404 RFC 9457 avec code stable, instance et identifiant de requête", async () => {
    const response = await request(app.getHttpServer())
      .get("/v1/route-inconnue?email=personne@example.com")
      .expect(404);
    expect(response.headers["content-type"]).toMatch(PROBLEM_JSON);
    expect(response.body).toEqual({
      type: "urn:choofcv:problem:not-found",
      title: "Not Found",
      status: 404,
      code: "NOT_FOUND",
      instance: "/v1/route-inconnue",
      requestId: response.headers["x-request-id"],
    });
  });

  it("validation Zod : 400 VALIDATION_FAILED, chemins et codes, sans recopier les valeurs", async () => {
    const response = await request(app.getHttpServer())
      .post("/v1/test-validation")
      .send({ name: "", count: "valeur-privee" })
      .expect(400);
    expect(response.headers["content-type"]).toMatch(PROBLEM_JSON);
    expect(response.body).toMatchObject({
      status: 400,
      code: "VALIDATION_FAILED",
      type: "urn:choofcv:problem:validation-failed",
      errors: [
        { path: "name", code: "too_small" },
        { path: "count", code: "invalid_type" },
      ],
    });
    expect(JSON.stringify(response.body)).not.toContain("valeur-privee");
  });

  it("validation Zod : 201 et donnée validée sur une entrée correcte", async () => {
    const response = await request(app.getHttpServer())
      .post("/v1/test-validation")
      .send({ name: "ok", count: 2 })
      .expect(201);
    expect(response.body).toEqual({ name: "ok", count: 2 });
  });

  it("JSON mal formé : 400 BAD_REQUEST en RFC 9457", async () => {
    const response = await request(app.getHttpServer())
      .post("/v1/test-validation")
      .set("Content-Type", "application/json")
      .send('{"name":')
      .expect(400);
    expect(response.headers["content-type"]).toMatch(PROBLEM_JSON);
    expect(response.body).toMatchObject({ status: 400, code: "BAD_REQUEST" });
  });

  it("erreur inattendue : 500 INTERNAL_ERROR sans fuite du message interne", async () => {
    const response = await request(app.getHttpServer()).get("/v1/test-failure").expect(500);
    expect(response.headers["content-type"]).toMatch(PROBLEM_JSON);
    expect(response.body).toMatchObject({ status: 500, code: "INTERNAL_ERROR" });
    expect(JSON.stringify(response.body)).not.toContain("secret-interne");
  });

  it("en-têtes de sécurité (helmet) et absence de X-Powered-By", async () => {
    const response = await request(app.getHttpServer()).get("/health").expect(200);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(response.headers["strict-transport-security"]).toMatch(/max-age=/);
    expect(response.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("corrélation : x-request-id valide repris, invalide remplacé", async () => {
    const valid = await request(app.getHttpServer())
      .get("/health")
      .set("x-request-id", "client-req-0001")
      .expect(200);
    expect(valid.headers["x-request-id"]).toBe("client-req-0001");

    const invalid = await request(app.getHttpServer())
      .get("/health")
      .set("x-request-id", "bad id\twith spaces")
      .expect(200);
    expect(invalid.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("logs JSON corrélés sans données personnelles", async () => {
    await request(app.getHttpServer())
      .get("/v1/route-inconnue?email=fuite@example.com")
      .set("x-request-id", "log-correlation-42")
      .set("Authorization", "Bearer jeton-secret-123")
      .set("Cookie", "session=cookie-secret-456")
      .expect(404);

    const entry = logs.entries.find((line) => line["requestId"] === "log-correlation-42");
    expect(entry, logs.text).toBeDefined();
    expect(entry).toMatchObject({
      service: "choofcv-api",
      req: { method: "GET", path: "/v1/route-inconnue" },
      res: { statusCode: 404 },
    });
    expect(typeof entry?.["time"]).toBe("string");
    for (const sensitive of [
      "fuite@example.com",
      "jeton-secret-123",
      "cookie-secret-456",
      "remoteAddress",
    ]) {
      expect(logs.text).not.toContain(sensitive);
    }
  });

  it("OpenAPI 3 publié localement, avec /health et le composant ProblemDetails", async () => {
    const response = await request(app.getHttpServer()).get("/openapi.json").expect(200);
    expect(response.body.openapi).toMatch(/^3\./);
    expect(response.body.info).toMatchObject({ title: "CHOOF CV API", version: "1" });
    expect(Object.keys(response.body.paths)).toContain("/health");
    expect(response.body.paths["/health"].get.responses["503"].content).toHaveProperty(
      "application/problem+json",
    );
    expect(response.body.components.schemas.ProblemDetails.required).toEqual(
      expect.arrayContaining(["type", "title", "status", "code"]),
    );
    await request(app.getHttpServer()).get("/docs").expect(200);
    // Interface Swagger sans validateur en ligne : aucun appel à un service externe.
    const init = await request(app.getHttpServer()).get("/docs/swagger-ui-init.js").expect(200);
    expect(init.text).toMatch(/"validatorUrl":\s*null/);
  });
});

describe("API — base indisponible", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ databaseUp: false });
  });
  afterAll(async () => {
    await app.close();
  });

  it("GET /health : 503 SERVICE_UNAVAILABLE en RFC 9457, extension checks", async () => {
    const response = await request(app.getHttpServer()).get("/health").expect(503);
    expect(response.headers["content-type"]).toMatch(PROBLEM_JSON);
    expect(response.body).toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      checks: { database: "down" },
      instance: "/health",
    });
  });
});

describe("API — OpenAPI désactivé", () => {
  it("n'expose ni /openapi.json ni /docs", async () => {
    const { testConfig } = await import("./helpers.js");
    const app = await createTestApp({
      databaseUp: true,
      config: testConfig({ openApiEnabled: false }),
    });
    await request(app.getHttpServer()).get("/openapi.json").expect(404);
    await request(app.getHttpServer()).get("/docs").expect(404);
    await app.close();
  });
});
