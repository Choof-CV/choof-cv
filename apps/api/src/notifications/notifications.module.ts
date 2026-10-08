import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { DevicesController, NotificationsController } from "./notifications.controller.js";
import { NotificationsRepository } from "./notifications.repository.js";
import { NotificationsService } from "./notifications.service.js";
import { PushDispatcher } from "./push-dispatcher.js";
import { JournalPushProvider, PUSH_PROVIDER } from "./push-provider.js";

/**
 * Notifications (Lot 3.J, CDC §9.2) : liste dans l'application, lecture, appareils push et file d'envoi.
 * Fournisseur push : pilote journal (développement) tant que D-015 n'est pas validée.
 */
@Module({
  imports: [AuthModule],
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsRepository,
    NotificationsService,
    PushDispatcher,
    { provide: PUSH_PROVIDER, useClass: JournalPushProvider },
  ],
  exports: [PushDispatcher],
})
export class NotificationsModule {}
