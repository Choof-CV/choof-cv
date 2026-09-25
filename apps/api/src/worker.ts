import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { reportFatal } from "./bootstrap/fatal.js";
import { loadWorkerConfig } from "./config/app-config.js";
import { WorkerModule } from "./worker/worker.module.js";

/** Point d'entrée du worker (même base de code que l'API, D-004). */
async function bootstrap(): Promise<void> {
  const config = loadWorkerConfig();
  const app = await NestFactory.createApplicationContext(WorkerModule.register(config), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  await app.init();
}

bootstrap().catch((error: unknown) => reportFatal("choofcv-worker", error));
