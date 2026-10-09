import { Global, Module } from "@nestjs/common";
import { AnalyticsStore } from "./analytics.store.js";
import { TelemetryController } from "./telemetry.controller.js";

/** Mesure (CDC §12.1, §13, §14) : événements analytiques et erreurs techniques, dans la base de l'API. */
@Global()
@Module({
  controllers: [TelemetryController],
  providers: [AnalyticsStore],
  exports: [AnalyticsStore],
})
export class AnalyticsModule {}
