import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import pg from "pg";
import type { DatabaseConfig } from "../config/app-config.js";

export class Database {
  readonly pool: pg.Pool;
  private readonly schema: string | null;
  constructor(config: DatabaseConfig) {
    const schema = config.schema ?? "choofcv_v1";
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new Error("Invalid database schema");
    this.schema = config.options ? null : schema;
    this.pool = new pg.Pool({
      ...config,
      options: config.options ?? `-c search_path=${schema}`,
      max: 5,
      connectionTimeoutMillis: 5000,
      query_timeout: 15_000,
      idleTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      application_name: "choofcv-business",
    });
    this.pool.on("error", () => {
      /* Individual requests report availability without exposing connection details. */
    });
  }
  async transaction<T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async schemaName(): Promise<string> {
    const name = (await this.pool.query<{ name: string }>("SELECT current_schema() AS name"))
      .rows[0]?.name;
    if (!name || !/^[a-z][a-z0-9_]{0,62}$/.test(name)) throw new Error("Invalid database schema");
    return name;
  }
  async migrate() {
    const directory = new URL("../../migrations/", import.meta.url);
    await this.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(731011)");
      if (this.schema) await client.query(`CREATE SCHEMA IF NOT EXISTS ${this.schema}`);
      await client.query(
        "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
      );
      const files = (await readdir(directory))
        .filter((file) => /^\d{3}[-\w]+\.sql$/.test(file))
        .sort();
      for (const name of files) {
        const sql = await readFile(new URL(name, directory), "utf8");
        const checksum = createHash("sha256").update(sql).digest("hex");
        const existing = await client.query<{ checksum: string }>(
          "SELECT checksum FROM schema_migrations WHERE name=$1",
          [name],
        );
        if (existing.rows[0]) {
          if (existing.rows[0].checksum !== checksum)
            throw new Error(`Applied migration changed: ${name}`);
          continue;
        }
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)", [
          name,
          checksum,
        ]);
      }
    });
  }
  async onApplicationShutdown() {
    await this.pool.end();
  }
}
