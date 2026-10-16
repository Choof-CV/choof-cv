import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { beforeAll, afterAll, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { loadApiConfig, type DatabaseConfig } from "../../src/config/app-config.js";
import { createDatabasePool } from "../../src/database/database.module.js";
import { createBackup, restoreBackup } from "../../src/operations/backup.js";
import { POSTGRES_TEST_IMAGE } from "./postgres-image.js";

// Ephemeral TLS certificates and isolated PostgreSQL only. OpenSSL is already available on the WSL/CI runner.
let directory = "";
let container: StartedPostgreSqlContainer | undefined;
let database: DatabaseConfig;
function certificate(name: string, san: string) {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-keyout",
      join(directory, name + ".key"),
      "-out",
      join(directory, name + ".crt"),
      "-subj",
      "/CN=test-postgres",
      "-addext",
      "subjectAltName=" + san,
    ],
    { stdio: "ignore" },
  );
}
function config(host: string, ca: string): DatabaseConfig {
  if (!container) throw new Error("test container missing");
  const password = container.getPassword();
  return loadApiConfig(
    {
      DATABASE_HOST: host,
      DATABASE_PORT: String(container.getPort()),
      DATABASE_USER: container.getUsername(),
      DATABASE_NAME: container.getDatabase(),
      DATABASE_PASSWORD_FILE: "test-password",
      DATABASE_SSL_MODE: "verify-full",
      DATABASE_SSL_CA_FILE: ca,
    },
    (path) => (path === "test-password" ? password : readFileSync(path, "utf8")),
  ).database;
}
beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), "choofcv-tls-it-"));
  certificate("server", "IP:127.0.0.1,DNS:db.example.test");
  certificate("untrusted", "DNS:untrusted.example.test");
  container = await new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
    .withDatabase("choofcv_tls_it")
    .withUsername("choofcv_tls_it")
    .withPassword(randomBytes(18).toString("hex"))
    .withCopyFilesToContainer([
      { source: join(directory, "server.key"), target: "/tmp/server.key" },
      { source: join(directory, "server.crt"), target: "/tmp/server.crt" },
    ])
    .withCommand([
      "sh",
      "-c",
      "chown postgres:postgres /tmp/server.key /tmp/server.crt && chmod 600 /tmp/server.key && exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/server.crt -c ssl_key_file=/tmp/server.key",
    ])
    .start();
  database = config("127.0.0.1", join(directory, "server.crt"));
}, 180000);
afterAll(async () => {
  await container?.stop();
  if (directory) rmSync(directory, { recursive: true, force: true });
});
it("API pool, migrations and backup/restore use a real verified TLS PostgreSQL connection", async () => {
  await migrate({ direction: "up", count: Infinity, database });
  const pool = createDatabasePool(database);
  try {
    expect(
      (
        await pool.query<{ ssl: boolean }>(
          "SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()",
        )
      ).rows[0]?.ssl,
    ).toBe(true);
  } finally {
    await pool.end();
  }
  const tools = {
    wrapper: fileURLToPath(new URL("../../scripts/pg-client-docker.sh", import.meta.url)),
  };
  const backup = await createBackup({
    database,
    storage: null,
    directory: join(directory, "backups"),
    tools,
  });
  expect(backup.manifest.complete).toBe(true);
  const restored = await restoreBackup({
    database,
    path: backup.path,
    targetDatabase: "choofcv_tls_restored",
    storage: null,
    tools,
  });
  expect(restored.tables).toBeGreaterThan(50);
});
it("rejects a certificate signed by another trust root", async () => {
  const client = new pg.Client({
    ...config("127.0.0.1", join(directory, "untrusted.crt")),
    connectionTimeoutMillis: 5000,
  });
  try {
    await expect(client.connect()).rejects.toThrow();
  } finally {
    await client.end();
  }
});
it("rejects a trusted certificate for a different host name", async () => {
  const client = new pg.Client({
    ...config("localhost", join(directory, "server.crt")),
    connectionTimeoutMillis: 5000,
  });
  try {
    await expect(client.connect()).rejects.toThrow(/Hostname|altnames|IP/);
  } finally {
    await client.end();
  }
});
