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

describe("PostgreSQL TLS configuration", () => {
  const base = { DATABASE_PASSWORD_FILE: "/db-password" };
  it("keeps local development explicitly unencrypted", () => {
    expect(loadApiConfig(base, secret).database.ssl).toBe(false);
  });
  it("loads the same trust root for pg and backup tools, without disabling verification", () => {
    const config = loadApiConfig(
      { ...base, DATABASE_SSL_MODE: "verify-full", DATABASE_SSL_CA_FILE: "/ca.pem" },
      (path) => (path === "/ca.pem" ? "test-ca\n" : "secret-password"),
    );
    expect(config.database.ssl).toMatchObject({
      ca: "test-ca",
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
    });
    expect(config.database.sslRootCertFile).toBe("/ca.pem");
  });
  it("refuses unverified TLS modes and incomplete or conflicting configurations", () => {
    for (const mode of ["require", "prefer", "no-verify"]) {
      expect(() => loadApiConfig({ ...base, DATABASE_SSL_MODE: mode }, secret)).toThrow(
        /DATABASE_SSL_MODE/,
      );
    }
    expect(() => loadApiConfig({ ...base, DATABASE_SSL_MODE: "verify-full" }, secret)).toThrow(
      /DATABASE_SSL_CA_FILE/,
    );
    expect(() => loadApiConfig({ ...base, DATABASE_SSL_CA_FILE: "/ca" }, secret)).toThrow(
      /DATABASE_SSL_MODE/,
    );
  });
  it("reports an unreadable or empty CA without leaking reader errors", () => {
    const env = { ...base, DATABASE_SSL_MODE: "verify-full", DATABASE_SSL_CA_FILE: "/ca" };
    expect(() =>
      loadApiConfig(env, (path) => {
        if (path === "/ca") throw new Error("PRIVATE-DATA");
        return "password";
      }),
    ).toThrow("DATABASE_SSL_CA_FILE is not readable");
    expect(() => loadApiConfig(env, (path) => (path === "/ca" ? " " : "password"))).toThrow(
      /DATABASE_SSL_CA_FILE is empty/,
    );
  });
});
