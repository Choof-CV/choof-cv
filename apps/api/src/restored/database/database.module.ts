import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from "@nestjs/common";
import pg from "pg";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";

/** Jeton d'injection du pool PostgreSQL applicatif (requêtes SQL paramétrées, sans ORM : O-002). */
export const DATABASE_POOL = Symbol("DATABASE_POOL");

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
      useFactory: (config: ApiConfig) =>
        new pg.Pool({
          ...config.database,
          max: 10,
          connectionTimeoutMillis: 5000,
          query_timeout: 10_000,
          idleTimeoutMillis: 30_000,
        }),
    },
    DatabasePoolLifecycle,
  ],
  exports: [DATABASE_POOL],
})
export class DatabaseModule {}
