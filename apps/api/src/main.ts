import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { configureApp } from "./bootstrap/configure-app.js";
import { reportFatal } from "./bootstrap/fatal.js";
import { installProcessErrorReporting } from "./common/errors/error-reporter.js";
import { loadApiConfig } from "./config/app-config.js";

/** Point d'entrée de l'API HTTP. */
async function bootstrap(): Promise<void> {
  const config = loadApiConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    bufferLogs: true,
  });
  configureApp(app, config);
  await app.listen(config.port, config.host);
}

installProcessErrorReporting("choofcv-api");
bootstrap().catch((error: unknown) => reportFatal("choofcv-api", error));
