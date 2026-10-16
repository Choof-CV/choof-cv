import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import { LIVE_PROVIDER, NoLiveProvider } from "./live-provider.js";
import { LiveKitProvider } from "./livekit-provider.js";
import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";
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
 * Visio intégrée : `LIVE_PROVIDER` (D-013 / O-004 ouverts : aucun fournisseur, lien de visio de l'entreprise).
 */
@Module({
  imports: [AuthModule, RecruiterModule],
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
        config.livekit ? new LiveKitProvider(config.livekit) : new NoLiveProvider(),
    },
  ],
  exports: [SpeedMeetingsRepository],
})
export class SpeedMeetingsModule {}
