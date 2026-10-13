import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { LiveEventsModule } from "../live-events/live-events.module.js";
import { CandidateProfileModule } from "../candidate-profile/candidate-profile.module.js";
import { MediaModule } from "../media/media.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import {
  CandidateConversationsController,
  RecruiterConversationsController,
} from "./messaging.controller.js";
import { MessagingRepository } from "./messaging.repository.js";
import { MessagingService } from "./messaging.service.js";

/**
 * Messagerie (Lot 3.J, CDC §9.1) : conversations après candidature ou invitation, messages texte et pièces jointes,
 * archivage, blocage, signalement, limites anti-spam. Entreprise et visibilité : module recruteur ; stockage des
 * pièces jointes : même stockage privé et même file de suppression que les fichiers du candidat (Lot 3.D).
 */
@Module({
  imports: [AuthModule, MediaModule, CandidateProfileModule, RecruiterModule, LiveEventsModule],
  controllers: [CandidateConversationsController, RecruiterConversationsController],
  providers: [MessagingRepository, MessagingService],
  exports: [MessagingRepository],
})
export class MessagingModule {}
