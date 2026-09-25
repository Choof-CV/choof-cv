import { describe, expect, it } from "vitest";
import { ConfigError, loadApiConfig, loadWorkerConfig } from "../src/config/app-config.js";

const secret = () => "mot-de-passe-de-test\n";

describe("loadApiConfig", () => {
  it("applique les valeurs par défaut et lit le mot de passe depuis un fichier", () => {
    const config = loadApiConfig({ DATABASE_PASSWORD_FILE: "/secrets/pw" }, secret);
    expect(config).toMatchObject({
      nodeEnv: "development",
      logLevel: "info",
      host: "127.0.0.1",
      port: 3000,
      openApiEnabled: true,
      database: {
        host: "127.0.0.1",
        port: 5432,
        database: "choofcv_dev",
        user: "choofcv_dev",
        password: "mot-de-passe-de-test",
      },
    });
  });

  it("échoue explicitement si DATABASE_PASSWORD_FILE manque", () => {
    expect(() => loadApiConfig({}, secret)).toThrow(ConfigError);
    expect(() => loadApiConfig({}, secret)).toThrow(/DATABASE_PASSWORD_FILE/);
  });

  it("liste les variables invalides", () => {
    expect(() =>
      loadApiConfig({ DATABASE_PASSWORD_FILE: "/pw", PORT: "abc", LOG_LEVEL: "bavard" }, secret),
    ).toThrow(/PORT, LOG_LEVEL|LOG_LEVEL, PORT/);
  });

  it("refuse un fichier de mot de passe illisible ou vide, sans afficher son contenu", () => {
    const unreadable = () => {
      throw new Error("ENOENT");
    };
    expect(() => loadApiConfig({ DATABASE_PASSWORD_FILE: "/absent" }, unreadable)).toThrow(
      /not readable/,
    );
    expect(() => loadApiConfig({ DATABASE_PASSWORD_FILE: "/vide" }, () => "  \n")).toThrow(/empty/);
  });

  it("désactive OpenAPI par défaut en production, sauf demande explicite", () => {
    const base = { DATABASE_PASSWORD_FILE: "/pw", NODE_ENV: "production" };
    expect(loadApiConfig(base, secret).openApiEnabled).toBe(false);
    expect(loadApiConfig({ ...base, OPENAPI_ENABLED: "true" }, secret).openApiEnabled).toBe(true);
  });
});

describe("loadWorkerConfig", () => {
  it("n'exige aucune variable de base de données", () => {
    expect(loadWorkerConfig({})).toEqual({ nodeEnv: "development", logLevel: "info" });
  });
});
