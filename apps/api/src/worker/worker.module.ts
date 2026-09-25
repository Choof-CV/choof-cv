import { type DynamicModule, Module } from "@nestjs/common";
import type { DestinationStream } from "pino";
import type { WorkerConfig } from "../config/app-config.js";
import { AppConfigModule } from "../config/config.module.js";
import { LoggingModule } from "../logging/logging.module.js";
import { WorkerLifecycleService } from "./worker-lifecycle.service.js";

/** Module racine du worker : même base de code que l'API (D-004), sans serveur HTTP. */
@Module({})
export class WorkerModule {
  static register(config: WorkerConfig, logDestination?: DestinationStream): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        AppConfigModule.forRoot(config),
        LoggingModule.forRoot({ service: "choofcv-worker", config, destination: logDestination }),
      ],
      providers: [WorkerLifecycleService],
    };
  }
}
