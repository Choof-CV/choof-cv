import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationShutdown,
} from "@nestjs/common";
import pg from "pg";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";

/** Jeton d'injection du pool PostgreSQL applicatif (requêtes SQL paramétrées, sans ORM : O-002). */
export const DATABASE_POOL = Symbol("DATABASE_POOL");

/**
 * Pool applicatif. Une connexion inactive coupée par le serveur (redémarrage de PostgreSQL, réseau) émet une erreur
 * sur le pool : sans écouteur, Node.js arrêterait toute l'API. Elle est journalisée (code seul) et le pool ouvre
 * une nouvelle connexion à la requête suivante.
 */
export function createDatabasePool(database: ApiConfig["database"]): pg.Pool {
  const pool = new pg.Pool({
    ...database,
    max: 10,
    connectionTimeoutMillis: 5000,
    query_timeout: 10_000,
    idleTimeoutMillis: 30_000,
  });
  const logger = new Logger("DatabasePool");
  pool.on("error", (error: Error & { code?: string }) => {
    logger.warn(`idle PostgreSQL client error (${error.code ?? error.name})`);
  });
  return pool;
}

@Injectable()
class DatabasePoolLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      inject: [APP_CONFIG],
      useFactory: (config: ApiConfig) => createDatabasePool(config.database),
    },
    DatabasePoolLifecycle,
  ],
  exports: [DATABASE_POOL],
})
export class DatabaseModule {}
