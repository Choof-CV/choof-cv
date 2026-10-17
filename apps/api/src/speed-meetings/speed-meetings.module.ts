import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";
import { MatchingModule } from "../matching/matching.module.js";
import { LIVE_PROVIDER, LiveKitProvider, NoLiveProvider } from "./live-provider.js";
import { SpeedMeetingReminders } from "./speed-meeting-reminders.js";
import {
  AdminSpeedMeetingsController,
  CandidateSpeedMeetingsController,
  RecruiterSpeedMeetingsController,
} from "./speed-meetings.controller.js";
import { SpeedMeetingsRepository } from "./speed-meetings.repository.js";
import { SpeedMeetingsService } from "./speed-meetings.service.js";

/**
 * Speed Meetings et recrutement urgent (Lot 9, CDC §9.4, §15) : événements, alerte ciblée avec consentement,
 * invitations, inscriptions sans surbooking, liste d'attente, rappels, salle d'attente, décisions, tableau de bord.
 * Visio intégrée : `LIVE_PROVIDER`, LiveKit quand `LIVEKIT_*` est configuré (D-064), sinon lien de visio de
 * l'entreprise ; exporté pour les entretiens vidéo privés (invitations, §9.3).
 */
@Module({
  imports: [AuthModule, RecruiterModule, MatchingModule],
  controllers: [
    RecruiterSpeedMeetingsController,
    CandidateSpeedMeetingsController,
    AdminSpeedMeetingsController,
  ],
  providers: [
    SpeedMeetingsRepository,
    SpeedMeetingsService,
    SpeedMeetingReminders,
    {
      provide: LIVE_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: ApiConfig) =>
        config.live === undefined ? new NoLiveProvider() : new LiveKitProvider(config.live),
    },
  ],
  exports: [SpeedMeetingsRepository, LIVE_PROVIDER],
})
export class SpeedMeetingsModule {}
