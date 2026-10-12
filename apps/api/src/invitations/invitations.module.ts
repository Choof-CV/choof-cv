import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import { SpeedMeetingsModule } from "../speed-meetings/speed-meetings.module.js";
import {
  CandidateInvitationsController,
  RecruiterInvitationsController,
} from "./invitations.controller.js";
import { InvitationsRepository } from "./invitations.repository.js";
import { InvitationsService } from "./invitations.service.js";

/**
 * Invitations du recruteur vers le candidat (Lot 3.I, CDC §7.2, §7.4) : inviter à postuler, inviter à un entretien,
 * demander une information ; réponses du candidat. Entreprise et visibilité : services du module recruteur.
 */
@Module({
  imports: [AuthModule, RecruiterModule, SpeedMeetingsModule],
  controllers: [RecruiterInvitationsController, CandidateInvitationsController],
  providers: [InvitationsRepository, InvitationsService],
})
export class InvitationsModule {}
