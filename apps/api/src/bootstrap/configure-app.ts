import { VersioningType } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { markRequestStart } from "../analytics/request-metrics.js";
import { ProblemDetailsFilter } from "../common/errors/problem-details.filter.js";
import type { ApiConfig } from "../config/app-config.js";
import { setupOpenApi } from "../openapi/openapi.js";

/**
 * Configuration transverse de l'application HTTP, partagée par `main.ts` et les tests :
 * logs, mesure des délais, en-têtes de sécurité, versionnement `/v1`, erreurs RFC 9457, OpenAPI, arrêt propre.
 */
export function configureApp(app: NestExpressApplication, config: ApiConfig): void {
  app.useLogger(app.get(Logger));
  app.disable("x-powered-by");
  // Derrière un reverse proxy : adresse réelle du client pour les limites par adresse (fil public, télémétrie).
  if (config.trustProxyHops !== undefined) app.set("trust proxy", config.trustProxyHops);
  app.use(markRequestStart);
  app.use(helmet());
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
  if (config.openApiEnabled) {
    setupOpenApi(app);
  }
}
