import { type DynamicModule, Module } from "@nestjs/common";
import type { DestinationStream } from "pino";
import type { ApiConfig } from "./config/app-config.js";
import { AppConfigModule } from "./config/config.module.js";
import { HealthModule } from "./health/health.module.js";
import { LoggingModule } from "./logging/logging.module.js";

export interface AppModuleOptions {
  /** Flux des logs (tests) ; par défaut, la sortie standard. */
  logDestination?: DestinationStream;
}

/** Module racine de l'API HTTP (monolithe modulaire, D-004). Aucun module métier au LOT 03. */
@Module({})
export class AppModule {
  static register(config: ApiConfig, options: AppModuleOptions = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        AppConfigModule.forRoot(config),
        LoggingModule.forRoot({
          service: "choofcv-api",
          config,
          destination: options.logDestination,
        }),
        HealthModule,
      ],
    };
  }
}
