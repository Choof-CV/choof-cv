import { type DynamicModule, Module } from "@nestjs/common";
import { APP_CONFIG, type WorkerConfig } from "./app-config.js";

/** Expose la configuration déjà validée (chargée avant la création de l'application). */
@Module({})
export class AppConfigModule {
  static forRoot(config: WorkerConfig): DynamicModule {
    return {
      module: AppConfigModule,
      global: true,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}
