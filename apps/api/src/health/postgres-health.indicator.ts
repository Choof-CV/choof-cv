import { Inject, Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import pg from "pg";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";

/**
 * Contrôle de disponibilité de PostgreSQL pour `/health` (LOT 03 : seul usage du pilote `pg`,
 * sans ORM ni requête métier). Pool minimal, délais courts.
 */
@Injectable()
export class PostgresHealthIndicator implements OnApplicationShutdown {
  private readonly logger = new Logger(PostgresHealthIndicator.name);
  private readonly pool: pg.Pool;

  constructor(@Inject(APP_CONFIG) config: ApiConfig) {
    this.pool = new pg.Pool({
      ...config.database,
      max: 1,
      connectionTimeoutMillis: 2000,
      query_timeout: 2000,
      idleTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      application_name: "choofcv-api-health",
    });
    // Sans écouteur, une erreur d'un client inactif arrêterait le processus.
    this.pool.on("error", (error: Error & { code?: string }) => {
      this.logger.warn(`idle PostgreSQL client error (${error.code ?? error.name})`);
    });
  }

  async isUp(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      this.logger.warn(
        `database health check failed (${typeof code === "string" ? code : "unknown"})`,
      );
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
