import { randomBytes } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresHealthIndicator } from "../../src/health/postgres-health.indicator.js";
import { createTestApp, testConfig } from "../helpers.js";
import { POSTGRES_TEST_IMAGE } from "./postgres-image.js";

// Intégration réelle avec PostgreSQL 18.6 (Testcontainers) : aucune table, aucune migration.
describe("intégration PostgreSQL (Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;

  const server = () => {
    if (!app) {
      throw new Error("application non démarrée");
    }
    return app.getHttpServer();
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
      .withDatabase("choofcv_it")
      .withUsername("choofcv_it")
      .withPassword(randomBytes(18).toString("hex"))
      .start();
    const config = testConfig({
      database: {
        host: container.getHost(),
        port: container.getPort(),
        database: container.getDatabase(),
        user: container.getUsername(),
        password: container.getPassword(),
      },
    });
    app = await createTestApp({ config });
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("le contrôle PostgreSQL réel répond « disponible »", async () => {
    expect(await app?.get(PostgresHealthIndicator).isUp()).toBe(true);
  });

  it("GET /health : 200 avec une vraie base PostgreSQL 18", async () => {
    const response = await request(server()).get("/health").expect(200);
    expect(response.body).toEqual({ status: "ok", checks: { database: "up" } });
  });

  it("GET /health : 503 SERVICE_UNAVAILABLE une fois la base arrêtée", async () => {
    await container?.stop();
    container = undefined;
    const response = await request(server()).get("/health").expect(503);
    expect(response.body).toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      checks: { database: "down" },
    });
  });
});
