import pg from "pg";
import { loadApiConfig } from "./config/app-config.js";
import { reportFatal } from "./bootstrap/fatal.js";
import { migrateRestoredBusiness } from "./restored/migrate.js";

async function migrate() {
  const config = loadApiConfig().restoredBusiness;
  if (!config) throw new Error("RESTORED_BUSINESS_ENABLED must be true");
  const schema = process.env.RESTORED_BUSINESS_SCHEMA ?? "public";
  const pool = new pg.Pool(config.database);
  try {
    await migrateRestoredBusiness(pool, schema);
    process.stdout.write("Business database migrations applied.\n");
  } finally {
    await pool.end();
  }
}
migrate().catch((error: unknown) => reportFatal("choofcv-business-migrations", error));
