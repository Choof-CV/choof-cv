import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { DevicesController, NotificationsController } from "./notifications.controller.js";
import { NotificationsRepository } from "./notifications.repository.js";
import { NotificationsService } from "./notifications.service.js";
import { PushDispatcher } from "./push-dispatcher.js";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";
import { NativePushProvider } from "./native-push.js";
import { JournalPushProvider, PUSH_PROVIDER } from "./push-provider.js";

/**
 * Notifications (Lot 3.J, CDC §9.2) : liste dans l'application, lecture, appareils push et file d'envoi.
 * Fournisseur push : APNs et FCM quand les identifiants sont configurés (D-015), sinon pilote journal
 * (développement uniquement).
 */
@Module({
  imports: [AuthModule],
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsRepository,
    NotificationsService,
    PushDispatcher,
    JournalPushProvider,
    {
      provide: PUSH_PROVIDER,
      inject: [APP_CONFIG, JournalPushProvider],
      useFactory: (config: ApiConfig, journal: JournalPushProvider) =>
        config.push === undefined ? journal : new NativePushProvider(config.push),
    },
  ],
  exports: [PushDispatcher],
})
export class NotificationsModule {}
