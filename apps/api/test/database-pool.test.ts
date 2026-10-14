import { describe, expect, it } from "vitest";
import { createDatabasePool } from "../src/database/database.module.js";

describe("pool PostgreSQL applicatif", () => {
  it("une connexion inactive coupée (redémarrage de PostgreSQL) ne fait jamais planter l'API", async () => {
    const pool = createDatabasePool({
      host: "127.0.0.1",
      port: 5432,
      database: "inutilisee",
      user: "inutilise",
      password: "inutilise",
    });
    const cut = Object.assign(new Error("Connection terminated unexpectedly"), { code: "57P01" });
    // Sans écouteur, `emit("error")` lèverait l'erreur (et Node.js arrêterait le processus).
    expect(() => pool.emit("error", cut)).not.toThrow();
    await pool.end();
  });
});

it("forwards the verified TLS configuration to node-postgres", async () => {
  const ssl = { ca: "test-ca", rejectUnauthorized: true, minVersion: "TLSv1.2" } as const;
  const pool = createDatabasePool({
    host: "db.example.test",
    port: 5432,
    database: "test",
    user: "app",
    password: "test",
    ssl,
  });
  expect(pool.options.ssl).toEqual(ssl);
  await pool.end();
});
