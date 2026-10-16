import { loadApiConfig } from "./config/app-config.js";
import { Database } from "./database/database.js";
import { reportFatal } from "./bootstrap/fatal.js";
async function migrate() {
  const db = new Database(loadApiConfig().database);
  try {
    await db.migrate();
    process.stdout.write("Versioned database migrations applied.\n");
  } finally {
    await db.onApplicationShutdown();
  }
}
migrate().catch((error: unknown) => reportFatal("choofcv-migrations", error));
