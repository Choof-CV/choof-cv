import { describe, expect, it } from "vitest";
import { loadApiConfig } from "../src/config/app-config.js";
import { pgToolEnvironment } from "../src/database/pg-tool-environment.js";
import { preparationChecks } from "../src/operations/preflight.js";

const database = {
  host: "db.example.test",
  port: 5432,
  user: "app",
  database: "staging",
  password: "sensitive-password",
};
const tls = { rejectUnauthorized: true, ca: "test-ca", minVersion: "TLSv1.2" } as const;
describe("PostgreSQL tools TLS", () => {
  it("forces verified TLS and removes inherited connection overrides", () => {
    const env = pgToolEnvironment(
      { ...database, ssl: tls, sslRootCertFile: "/ca.pem" },
      {
        PATH: "/bin",
        PGSSLMODE: "disable",
        PGHOSTADDR: "unrelated-db",
        PGSERVICE: "unrelated-service",
        PGSSLKEY: "unrelated-key",
      },
    );
    expect(env).toMatchObject({
      PATH: "/bin",
      PGHOST: database.host,
      PGDATABASE: "staging",
      PGPASSWORD: database.password,
      PGSSLMODE: "verify-full",
      PGSSLROOTCERT: "/ca.pem",
      PGGSSENCMODE: "disable",
    });
    expect(env["PGHOSTADDR"]).toBeUndefined();
    expect(env["PGSERVICE"]).toBeUndefined();
    expect(env["PGSSLKEY"]).toBeUndefined();
  });
  it("keeps local backups in the explicit local mode", () => {
    const env = pgToolEnvironment(database, {
      PGSSLMODE: "verify-full",
      PGSSLROOTCERT: "/wrong-ca",
    });
    expect(env["PGSSLMODE"]).toBe("disable");
    expect(env["PGSSLROOTCERT"]).toBeUndefined();
  });
  it("never downgrades a TLS backup when its CA path is missing", () => {
    expect(() => pgToolEnvironment({ ...database, ssl: tls })).toThrow(/DATABASE_SSL_CA_FILE/);
  });
});
describe("preproduction preparation", () => {
  it("reports missing external services without disclosing loaded credentials", () => {
    const config = loadApiConfig({ DATABASE_PASSWORD_FILE: "/pw" }, () => "sensitive-password");
    const checks = preparationChecks(config);
    expect(checks.filter((check) => !check.ok).map((check) => check.id)).toEqual(
      expect.arrayContaining([
        "environment",
        "database-tls",
        "media",
        "sms",
        "ios-push",
        "android-push",
        "live",
      ]),
    );
    expect(JSON.stringify(checks)).not.toContain("sensitive-password");
  });
  it("a complete configuration is only reported as configured, not as delivered", () => {
    const config = loadApiConfig(
      { NODE_ENV: "production", DATABASE_PASSWORD_FILE: "/pw" },
      () => "sensitive-password",
    );
    config.database = { ...database, ssl: tls, sslRootCertFile: "/ca.pem" };
    config.media = {
      endpoint: "https://s3.example.test",
      region: "test",
      bucket: "private",
      accessKeyId: "secret-access-key",
      secretAccessKey: "secret-storage-key",
    };
    config.videoFfmpegPath = "/ffmpeg";
    config.smtp = {
      host: "smtp.example.test",
      port: 465,
      tls: "implicit",
      from: "mail@example.test",
    };
    config.twilio = { accountSid: "sid", authToken: "secret-sms-token", from: "+212600000000" };
    config.push = {
      apns: {
        keyId: "key",
        teamId: "team",
        privateKey: "secret-push-key",
        bundleId: "ma.choofcv.app",
        environment: "production",
      },
      fcm: {
        projectId: "project",
        clientEmail: "fcm@example.test",
        privateKey: "secret-google-key",
        tokenUri: "https://oauth2.googleapis.com/token",
      },
    };
    config.live = {
      url: "wss://live.example.test",
      apiKey: "public-key",
      apiSecret: "secret-live-key",
    };
    const checks = preparationChecks(config);
    expect(checks.every((check) => check.ok)).toBe(true);
    expect(JSON.stringify(checks)).not.toMatch(/secret-(access|storage|sms|push|google|live)/);
    config.database.user = "postgres";
    expect(preparationChecks(config).find((check) => check.id === "database-role")?.ok).toBe(false);
  });
});
