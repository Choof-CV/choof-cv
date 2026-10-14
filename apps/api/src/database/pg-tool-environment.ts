import type { DatabaseConfig } from "../config/app-config.js";

/** Identical TLS policy for libpq and node-postgres; inherited PG* cannot redirect a backup. */
export function pgToolEnvironment(
  database: DatabaseConfig,
  inherited: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env = Object.fromEntries(
    Object.entries(inherited).filter(([name]) => !name.startsWith("PG")),
  );
  if (database.ssl && !database.sslRootCertFile)
    throw new Error("DATABASE_SSL_CA_FILE is required for PostgreSQL backup tools");
  return {
    ...env,
    PGHOST: database.host,
    PGPORT: String(database.port),
    PGUSER: database.user,
    PGPASSWORD: database.password,
    PGDATABASE: database.database,
    PGSSLMODE: database.ssl ? "verify-full" : "disable",
    ...(database.ssl ? { PGSSLROOTCERT: database.sslRootCertFile } : {}),
    PGGSSENCMODE: "disable",
    PGCONNECT_TIMEOUT: "10",
    PGSSLMINPROTOCOLVERSION: "TLSv1.2",
  };
}
