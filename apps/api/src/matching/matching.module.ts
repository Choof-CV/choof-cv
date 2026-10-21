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
import { TalentDigestRepository } from "./talent-digest.repository.js";
import { TalentDigests } from "./talent-digest.service.js";

/**
 * Matching MVP (Lot 8, CDC §8) : score explicable sur 6 critères pondérés, recommandations d'offres au candidat,
 * tri par pertinence de l'entreprise, pondérations administrables et audit des scores conservés ; notification des
 * nouveaux talents compatibles au recruteur (D-074).
 */
@Module({
  imports: [AuthModule, RecruiterModule],
  controllers: [CandidateMatchingController, RecruiterMatchingController, AdminMatchingController],
  // TalentDigests : « Nouveaux talents pour vous » (D-074), passage périodique dans le worker.
  providers: [MatchingRepository, MatchingService, TalentDigestRepository, TalentDigests],
  // Moteur et données du matching réutilisés par les recommandations de Speed Meetings.
  exports: [MatchingRepository],
})
export class MatchingModule {}
