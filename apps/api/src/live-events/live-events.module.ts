import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import { SpeedMeetingsModule } from "../speed-meetings/speed-meetings.module.js";
import {
  AdminLiveEventsController,
  CandidateLiveEventsController,
  RecruiterLiveEventsController,
} from "./live-events.controller.js";
import { LiveEventsRepository } from "./live-events.repository.js";
import { LiveEventsService } from "./live-events.service.js";

/**
 * Directs (CDC §1, §5, §9.3) : événements emploi des entreprises vérifiées et pitchs des candidats, vidéo LiveKit
 * (`LIVE_PROVIDER`, D-064) sans enregistrement, chat de questions modéré par le présentateur, retrait par la
 * modération.
 */
@Module({
  imports: [AuthModule, RecruiterModule, SpeedMeetingsModule],
  controllers: [
    CandidateLiveEventsController,
    RecruiterLiveEventsController,
    AdminLiveEventsController,
  ],
  providers: [LiveEventsRepository, LiveEventsService],
  exports: [LiveEventsRepository],
})
export class LiveEventsModule {}
