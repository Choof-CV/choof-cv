import { TEAM_DELIVERY, type TeamDelivery } from "../src/restored/team/team-delivery.js";
import type { Type } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import type { DestinationStream } from "pino";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap/configure-app.js";
import type { ApiConfig } from "../src/config/app-config.js";
import { PostgresHealthIndicator } from "../src/health/postgres-health.indicator.js";
import type { SpeedMeetingDemoOptions } from "../src/speed-meetings/module.js";
import { VERIFICATION_DELIVERY } from "../src/identity/module.js";
import type { VerificationDelivery } from "../src/identity/delivery.js";
import { MEDIA_STORAGE, type MediaStorage } from "../src/restored/media/media-storage.js";
import { LIVE_PROVIDER, type LiveProvider } from "../src/restored/speed-meetings/live-provider.js";
import {
  NATIVE_PUSH_PROVIDER,
  type NativePushProvider,
} from "../src/restored/notifications/native-push-provider.js";
import {
  VIDEO_PROCESSOR,
  VerificationVideoProcessor,
} from "../src/restored/media/video-processor.js";

export function testConfig(overrides: Partial<ApiConfig> = {}): ApiConfig {
  return {
    nodeEnv: "test",
    logLevel: "info",
    host: "127.0.0.1",
    port: 0,
    openApiEnabled: true,
    database: {
      host: "127.0.0.1",
      port: 5432,
      database: "test",
      user: "test",
      password: "not-a-real-password",
    },
    ...overrides,
  };
}

/** Capture des lignes de log JSON émises par pino. */
export class LogCapture implements DestinationStream {
  readonly lines: string[] = [];

  write(chunk: string): void {
    this.lines.push(...chunk.split("\n").filter((line) => line.trim() !== ""));
  }

  get entries(): Record<string, unknown>[] {
    return this.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  get text(): string {
    return this.lines.join("\n");
  }
}

export interface TestAppOptions {
  teamDelivery?: TeamDelivery;
  config?: ApiConfig;
  /** Remplace le contrôle PostgreSQL (tests API sans base). Absent : contrôle réel. */
  databaseUp?: boolean;
  controllers?: Type[];
  logs?: LogCapture;
  speedMeetingDemo?: SpeedMeetingDemoOptions;
  verificationDelivery?: VerificationDelivery;
  restoredMediaStorage?: MediaStorage;
  liveProvider?: LiveProvider;
  nativePushProvider?: NativePushProvider;
}

export async function createTestApp(options: TestAppOptions = {}): Promise<NestExpressApplication> {
  const config = options.config ?? testConfig();
  let builder = Test.createTestingModule({
    imports: [
      AppModule.register(config, {
        logDestination: options.logs ?? new LogCapture(),
        ...(options.speedMeetingDemo ? { speedMeetingDemo: options.speedMeetingDemo } : {}),
      }),
    ],
    controllers: options.controllers ?? [],
  });
  if (options.databaseUp !== undefined) {
    const up = options.databaseUp;
    builder = builder
      .overrideProvider(PostgresHealthIndicator)
      .useValue({ isUp: () => Promise.resolve(up), onApplicationShutdown: () => undefined });
  }
  if (options.teamDelivery)
    builder = builder.overrideProvider(TEAM_DELIVERY).useValue(options.teamDelivery);
  if (options.verificationDelivery)
    builder = builder
      .overrideProvider(VERIFICATION_DELIVERY)
      .useValue(options.verificationDelivery);
  if (options.liveProvider)
    builder = builder.overrideProvider(LIVE_PROVIDER).useValue(options.liveProvider);
  if (options.nativePushProvider)
    builder = builder.overrideProvider(NATIVE_PUSH_PROVIDER).useValue(options.nativePushProvider);
  if (options.restoredMediaStorage)
    builder = builder
      .overrideProvider(MEDIA_STORAGE)
      .useValue(options.restoredMediaStorage)
      .overrideProvider(VIDEO_PROCESSOR)
      .useValue(new VerificationVideoProcessor(options.restoredMediaStorage));
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app, config);
  await app.init();
  return app;
}
