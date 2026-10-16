import { APP_INTERCEPTOR } from "@nestjs/core";
import { AdminModule } from "./admin/admin.module.js";
import { AdminPlatformModule } from "./admin-platform/admin-platform.module.js";
import { AccountModule } from "./account/account.module.js";
import { CampaignsModule } from "./campaigns/campaigns.module.js";
import { AnalyticsModule } from "./analytics/analytics.module.js";
import { AnalyticsInterceptor } from "./analytics/analytics.interceptor.js";
import { RequestTimingInterceptor } from "./analytics/request-metrics.js";
import { Module, type DynamicModule } from "@nestjs/common";
import type { ApiConfig } from "./config/app-config.js";
import { AppConfigModule } from "./config/config.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { RecruiterModule } from "./recruiter/recruiter.module.js";
import { CandidateJobsModule } from "./candidate-jobs/candidate-jobs.module.js";
import { MessagingModule } from "./messaging/messaging.module.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { CompanySpaceModule } from "./company-space/company-space.module.js";
import { MatchingModule } from "./matching/matching.module.js";
import { SpeedMeetingsModule } from "./speed-meetings/speed-meetings.module.js";
import { TeamModule } from "./team/team.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { BusinessFacade } from "./business-facade.js";
import { NotificationsRepository } from "./notifications/notifications.repository.js";
import { BUSINESS_PORT } from "../identity/business-port.js";
import { APP_CONFIG, type ApiConfig as RestoredApiConfig } from "./config/app-config.js";
import { NATIVE_PUSH_PROVIDER, FcmApnsProvider } from "./notifications/native-push-provider.js";
import { NativePushDispatcher } from "./notifications/native-push-dispatcher.js";
@Module({})
export class RestoredBusinessModule {
  static register(config: ApiConfig): DynamicModule {
    return {
      module: RestoredBusinessModule,
      global: true,
      imports: [
        AppConfigModule.forRoot(config),
        DatabaseModule,
        AuthModule,
        AnalyticsModule,
        AdminModule,
        AdminPlatformModule,
        AccountModule,
        CampaignsModule,
        RecruiterModule,
        TeamModule,
        CandidateJobsModule,
        MessagingModule,
        InvitationsModule,
        CompanySpaceModule,
        MatchingModule,
        SpeedMeetingsModule,
      ],
      providers: [
        { provide: APP_INTERCEPTOR, useClass: AnalyticsInterceptor },
        { provide: APP_INTERCEPTOR, useClass: RequestTimingInterceptor },
        {
          provide: NATIVE_PUSH_PROVIDER,
          inject: [APP_CONFIG],
          useFactory: (options: RestoredApiConfig) => new FcmApnsProvider(options.nativePush),
        },
        NativePushDispatcher,
        NotificationsRepository,
        BusinessFacade,
        { provide: BUSINESS_PORT, useExisting: BusinessFacade },
      ],
      exports: [BUSINESS_PORT],
    };
  }
}
