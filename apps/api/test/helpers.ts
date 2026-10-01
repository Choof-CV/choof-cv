import type { Type } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import type { DestinationStream } from "pino";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap/configure-app.js";
import type { ApiConfig } from "../src/config/app-config.js";
import { PostgresHealthIndicator } from "../src/health/postgres-health.indicator.js";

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
  config?: ApiConfig;
  /** Remplace le contrôle PostgreSQL (tests API sans base). Absent : contrôle réel. */
  databaseUp?: boolean;
  controllers?: Type[];
  logs?: LogCapture;
  /** Fournisseurs remplacés (ex. envoi des codes de vérification capturé par le test). */
  overrides?: { token: unknown; value: unknown }[];
  /** Modules de test supplémentaires (ex. contrôleurs de test qui importent AuthModule). */
  imports?: Type[];
}

export async function createTestApp(options: TestAppOptions = {}): Promise<NestExpressApplication> {
  const config = options.config ?? testConfig();
  let builder = Test.createTestingModule({
    imports: [
      AppModule.register(config, { logDestination: options.logs ?? new LogCapture() }),
      ...(options.imports ?? []),
    ],
    controllers: options.controllers ?? [],
  });
  if (options.databaseUp !== undefined) {
    const up = options.databaseUp;
    builder = builder
      .overrideProvider(PostgresHealthIndicator)
      .useValue({ isUp: () => Promise.resolve(up), onApplicationShutdown: () => undefined });
  }
  for (const { token, value } of options.overrides ?? []) {
    builder = builder.overrideProvider(token).useValue(value);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app, config);
  await app.init();
  return app;
}
