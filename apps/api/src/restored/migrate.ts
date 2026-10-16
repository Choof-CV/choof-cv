import { readFile, readdir } from "node:fs/promises";
import type pg from "pg";
/** Explicit setup command for a fresh business schema; existing migration names are respected. */
export async function migrateRestoredBusiness(pool: pg.Pool, schema: string) {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new Error("Invalid business schema");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(731017)");
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await client.query(`SET LOCAL search_path=${schema}`);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations(id serial PRIMARY KEY,name text NOT NULL UNIQUE,run_on timestamptz NOT NULL DEFAULT now())",
    );
    const directory = new URL("../../restored-migrations/", import.meta.url);
    const names = (await readdir(directory))
      .filter((n) => /^\d{17}_[a-z0-9_]+\.sql$/.test(n))
      .sort();
    for (const name of names) {
      const label = name.slice(0, -4);
      if (
        (await client.query("SELECT name FROM schema_migrations WHERE name=$1", [label])).rowCount
      )
        continue;
      const original = await readFile(new URL(name, directory), "utf8");
      const up = original.split("-- Up Migration")[1]?.split("-- Down Migration")[0];
      if (!up) throw new Error(`Missing up migration: ${name}`);
      const sql = up
        .replaceAll("public.", `${schema}.`)
        .replaceAll(
          "SET search_path = pg_catalog, public;",
          `SET search_path = pg_catalog, ${schema};`,
        );
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations(name,run_on)VALUES($1,now())", [label]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
