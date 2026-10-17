import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import {
  AdminMatchingController,
  CandidateMatchingController,
  RecruiterMatchingController,
} from "./matching.controller.js";
import { MatchingRepository } from "./matching.repository.js";
import { MatchingService } from "./matching.service.js";

/**
 * Matching MVP (Lot 8, CDC §8) : score explicable sur 6 critères pondérés, recommandations d'offres au candidat,
 * tri par pertinence de l'entreprise, pondérations administrables et audit des scores conservés.
 */
@Module({
  imports: [AuthModule, RecruiterModule],
  controllers: [CandidateMatchingController, RecruiterMatchingController, AdminMatchingController],
  providers: [MatchingRepository, MatchingService],
  // Moteur et données du matching réutilisés par les recommandations de Speed Meetings.
  exports: [MatchingRepository],
})
export class MatchingModule {}
