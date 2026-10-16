import "reflect-metadata";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { z } from "zod";
import { AppModule } from "./app.module.js";
import { configureApp } from "./bootstrap/configure-app.js";
import { reportFatal } from "./bootstrap/fatal.js";
import type { ApiConfig } from "./config/app-config.js";

async function bootstrap() {
  if (process.env.NODE_ENV === "production") throw new Error("Demo cannot run in production");
  const port = z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .parse(process.env.SPEED_MEETING_PORT ?? 3100);
  const iceSchema = z
    .array(
      z
        .object({
          urls: z.union([z.string().url(), z.array(z.string().url())]),
          username: z.string().optional(),
          credential: z.string().optional(),
        })
        .strict(),
    )
    .max(10);
  const iceServers = iceSchema.parse(JSON.parse(process.env.SPEED_MEETING_ICE_SERVERS ?? "[]"));
  const config: ApiConfig = {
    nodeEnv: "development",
    logLevel: "info",
    host: "127.0.0.1",
    port,
    openApiEnabled: true,
    database: {
      host: "127.0.0.1",
      port: 5432,
      database: "demo-unused",
      user: "demo-unused",
      password: "demo-unused",
    },
  };
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(config, {
      speedMeetingDemo: {
        dataFile: resolve(process.env.SPEED_MEETING_DATA_FILE ?? ".local/speed-meetings.json"),
        iceServers,
      },
    }),
    { bufferLogs: true },
  );
  configureApp(app, config);
  await app.listen(port, config.host);
  process.stdout.write(`Speed Meeting demo: http://127.0.0.1:${port}/speed-meeting-demo\n`);
}
bootstrap().catch((error: unknown) => reportFatal("choofcv-speed-meeting-demo", error));
