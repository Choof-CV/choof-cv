import {
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { SpeedMeetingController, SpeedMeetingPageController, ICE_SERVERS } from "./controller.js";
import { MeetingStore } from "./store.js";
import { SpeedMeetingService } from "./service.js";

export interface SpeedMeetingDemoOptions {
  dataFile: string | null;
  iceServers?: unknown[];
}
@Injectable()
class ReminderScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly logger = new Logger(ReminderScheduler.name);
  constructor(@Inject(SpeedMeetingService) private readonly service: SpeedMeetingService) {}
  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      void this.service
        .tick()
        .catch(() => this.logger.error("Speed Meeting reminder persistence failed"));
    }, 15_000);
    this.timer.unref();
  }
  onApplicationShutdown() {
    clearInterval(this.timer);
  }
}
@Module({})
export class SpeedMeetingModule {
  static demo(options: SpeedMeetingDemoOptions): DynamicModule {
    return {
      module: SpeedMeetingModule,
      controllers: [SpeedMeetingController, SpeedMeetingPageController],
      providers: [
        ReminderScheduler,
        {
          provide: SpeedMeetingService,
          useFactory: () => new SpeedMeetingService(new MeetingStore(options.dataFile)),
        },
        { provide: ICE_SERVERS, useValue: options.iceServers ?? [] },
      ],
    };
  }
}
