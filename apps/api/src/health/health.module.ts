import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller.js";
import { PostgresHealthIndicator } from "./postgres-health.indicator.js";

@Module({
  controllers: [HealthController],
  providers: [PostgresHealthIndicator],
})
export class HealthModule {}
