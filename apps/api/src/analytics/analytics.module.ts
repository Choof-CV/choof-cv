import { Global, Module } from "@nestjs/common";
import { AnalyticsStore } from "./analytics.store.js";
import { RequestMetricsStore } from "./request-metrics.js";
import { TelemetryController } from "./telemetry.controller.js";

/**
 * Mesure (CDC §12.1, §12.2, §13, §14) : événements analytiques, erreurs techniques, délais et disponibilité,
 * dans la base de l'API.
 */
@Global()
@Module({
  controllers: [TelemetryController],
  providers: [AnalyticsStore, RequestMetricsStore],
  exports: [AnalyticsStore, RequestMetricsStore],
})
export class AnalyticsModule {}
