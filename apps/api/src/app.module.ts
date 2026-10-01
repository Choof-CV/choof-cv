import { type DynamicModule, Module } from "@nestjs/common";
import type { DestinationStream } from "pino";
import { AuthModule } from "./auth/auth.module.js";
import { CandidateJobsModule } from "./candidate-jobs/candidate-jobs.module.js";
import { CandidateProfileModule } from "./candidate-profile/candidate-profile.module.js";
import type { ApiConfig } from "./config/app-config.js";
import { AppConfigModule } from "./config/config.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { LoggingModule } from "./logging/logging.module.js";
import { RecruiterModule } from "./recruiter/recruiter.module.js";
import { ReferentialsModule } from "./referentials/referentials.module.js";

export interface AppModuleOptions {
  /** Flux des logs (tests) ; par défaut, la sortie standard. */
  logDestination?: DestinationStream;
}

/** Module racine de l'API HTTP (monolithe modulaire, D-004). Premier module fonctionnel : authentification. */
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
        DatabaseModule,
        AuthModule,
        ReferentialsModule,
        CandidateProfileModule,
        CandidateJobsModule,
        RecruiterModule,
        InvitationsModule,
      ],
    };
  }
}
