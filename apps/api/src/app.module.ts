import { CampaignsModule } from "./campaigns/campaigns.module.js";
import { type DynamicModule, Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { AnalyticsInterceptor } from "./analytics/analytics.interceptor.js";
import { AnalyticsModule } from "./analytics/analytics.module.js";
import { RequestTimingInterceptor } from "./analytics/request-metrics.js";
import type { DestinationStream } from "pino";
import { AccountModule } from "./account/account.module.js";
import { AdminModule } from "./admin/admin.module.js";
import { AdminPlatformModule } from "./admin-platform/admin-platform.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CandidateJobsModule } from "./candidate-jobs/candidate-jobs.module.js";
import { CandidateProfileModule } from "./candidate-profile/candidate-profile.module.js";
import { CompanySpaceModule } from "./company-space/company-space.module.js";
import type { ApiConfig } from "./config/app-config.js";
import { AppConfigModule } from "./config/config.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { LoggingModule } from "./logging/logging.module.js";
import { MatchingModule } from "./matching/matching.module.js";
import { StreamsModule } from "./media/streams/streams.module.js";
import { MessagingModule } from "./messaging/messaging.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";
import { RecruiterModule } from "./recruiter/recruiter.module.js";
import { ReferentialsModule } from "./referentials/referentials.module.js";
import { SpeedMeetingsModule } from "./speed-meetings/speed-meetings.module.js";
import { LiveEventsModule } from "./live-events/live-events.module.js";
import { TalentsModule } from "./talents/talents.module.js";
import { TeamModule } from "./team/team.module.js";

export interface AppModuleOptions {
  /** Flux des logs (tests) ; par défaut, la sortie standard. */
  logDestination?: DestinationStream;
  service?: "choofcv-api" | "choofcv-worker";
}

/** Module racine de l'API HTTP (monolithe modulaire, D-004). Premier module fonctionnel : authentification. */
@Module({})
export class AppModule {
  static register(config: ApiConfig, options: AppModuleOptions = {}): DynamicModule {
    return {
      module: AppModule,
      providers: [
        { provide: APP_INTERCEPTOR, useClass: RequestTimingInterceptor },
        { provide: APP_INTERCEPTOR, useClass: AnalyticsInterceptor },
      ],
      imports: [
        AppConfigModule.forRoot(config),
        LoggingModule.forRoot({
          service: options.service ?? "choofcv-api",
          config,
          destination: options.logDestination,
        }),
        HealthModule,
        DatabaseModule,
        AnalyticsModule,
        AuthModule,
        ReferentialsModule,
        CandidateProfileModule,
        CandidateJobsModule,
        RecruiterModule,
        TalentsModule,
        InvitationsModule,
        MessagingModule,
        NotificationsModule,
        AdminModule,
        MatchingModule,
        SpeedMeetingsModule,
        LiveEventsModule,
        TeamModule,
        CompanySpaceModule,
        CampaignsModule,
        StreamsModule,
        AccountModule,
        AdminPlatformModule,
      ],
    };
  }
}
