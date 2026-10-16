import {
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type { ApiConfig } from "../config/app-config.js";
import { Database } from "../database/database.js";
import { PostgresMeetingStore } from "../speed-meetings/postgres-store.js";
import { SpeedMeetingService } from "../speed-meetings/service.js";
import {
  SpeedMeetingController,
  SpeedMeetingPageController,
  ICE_SERVERS,
} from "../speed-meetings/controller.js";
import { IdentityService } from "./service.js";
import { IdentityController, ProfileController } from "./controller.js";
import { MobileController } from "./mobile-controller.js";
import { MobileService } from "./mobile-service.js";
import { BUSINESS_PORT, type BusinessPort } from "./business-port.js";
import { LocalVerificationDelivery, MailpitVerificationDelivery } from "./delivery.js";
import { TEAM_DELIVERY, LocalTeamDelivery } from "../restored/team/team-delivery.js";
export const VERIFICATION_DELIVERY = Symbol("VERIFICATION_DELIVERY");

@Injectable()
class IdentityScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private readonly logger = new Logger(IdentityScheduler.name);
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(SpeedMeetingService) private readonly meetings: SpeedMeetingService,
  ) {}
  async onApplicationBootstrap() {
    await this.identity.db.pool.query("SELECT id FROM users LIMIT 0");
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = true;
      void this.run().finally(() => {
        this.running = false;
      });
    }, 15_000);
    this.timer.unref();
  }
  private async run() {
    try {
      await this.identity.flushOutbox();
      await this.meetings.tick();
    } catch {
      this.logger.error("Identity outbox or meeting reminder unavailable");
    }
  }
  onApplicationShutdown() {
    clearInterval(this.timer);
  }
}
@Module({})
export class IdentityModule {
  static register(config: ApiConfig): DynamicModule {
    const options = config.identity;
    if (!options) throw new Error("Identity configuration required");
    return {
      module: IdentityModule,
      global: true,
      exports: [IdentityService, TEAM_DELIVERY],
      controllers: [
        IdentityController,
        ProfileController,
        MobileController,
        SpeedMeetingController,
        SpeedMeetingPageController,
      ],
      providers: [
        { provide: TEAM_DELIVERY, useFactory: () => new LocalTeamDelivery(options) },
        { provide: Database, useFactory: () => new Database(config.database) },
        {
          provide: VERIFICATION_DELIVERY,
          useFactory: () =>
            options.delivery === "mailpit"
              ? new MailpitVerificationDelivery(options.mailpitUrl)
              : new LocalVerificationDelivery(options.outboxDirectory),
        },
        {
          provide: IdentityService,
          inject: [Database, VERIFICATION_DELIVERY],
          useFactory: (db: Database, delivery: import("./delivery.js").VerificationDelivery) =>
            new IdentityService(db, options.key, delivery),
        },
        {
          provide: SpeedMeetingService,
          inject: [Database],
          useFactory: (db: Database) =>
            new SpeedMeetingService(new PostgresMeetingStore(db), Date.now, false),
        },
        { provide: ICE_SERVERS, useValue: [] },
        {
          provide: MobileService,
          inject: [IdentityService, { token: BUSINESS_PORT, optional: true }],
          useFactory: (identity: IdentityService, business?: BusinessPort) =>
            new MobileService(identity, business),
        },
        IdentityScheduler,
      ],
    };
  }
}
