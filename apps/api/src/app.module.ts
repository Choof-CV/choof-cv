import { type DynamicModule, Module } from "@nestjs/common";
import type { DestinationStream } from "pino";
import type { ApiConfig } from "./config/app-config.js";
import { AppConfigModule } from "./config/config.module.js";
import { HealthModule } from "./health/health.module.js";
import { LoggingModule } from "./logging/logging.module.js";
import { SpeedMeetingModule, type SpeedMeetingDemoOptions } from "./speed-meetings/module.js";
import { IdentityModule } from "./identity/module.js";
import { RestoredBusinessModule } from "./restored/business.module.js";

export interface AppModuleOptions {
  /** Flux des logs (tests) ; par défaut, la sortie standard. */
  logDestination?: DestinationStream;
  speedMeetingDemo?: SpeedMeetingDemoOptions;
}

/** Module racine de l'API HTTP (monolithe modulaire, D-004). Aucun module métier au LOT 03. */
@Module({})
export class AppModule {
  static register(config: ApiConfig, options: AppModuleOptions = {}): DynamicModule {
    if (config.identity && config.nodeEnv === "production")
      throw new Error("Local verification delivery is forbidden in production");
    if (config.identity && options.speedMeetingDemo)
      throw new Error("Real identities and demo identities cannot be mixed");
    if (options.speedMeetingDemo && config.nodeEnv === "production") {
      throw new Error("Speed Meeting demo identities are forbidden in production");
    }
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
        ...(config.identity ? [IdentityModule.register(config)] : []),
        ...(config.identity && config.restoredBusiness
          ? [RestoredBusinessModule.register(config.restoredBusiness)]
          : []),
        ...(options.speedMeetingDemo ? [SpeedMeetingModule.demo(options.speedMeetingDemo)] : []),
      ],
    };
  }
}
