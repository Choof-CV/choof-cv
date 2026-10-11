import { Module } from "@nestjs/common";
import { CandidateVideoUploadsController } from "./video-uploads.controller.js";
import { VideoUploadsService } from "./video-uploads.service.js";
import { AuthModule } from "../auth/auth.module.js";
import { MediaModule } from "../media/media.module.js";
import { StreamsModule } from "../media/streams/streams.module.js";
import { CandidateMediaController } from "./candidate-media.controller.js";
import { CandidateMediaRepository } from "./candidate-media.repository.js";
import { CandidateMediaService } from "./candidate-media.service.js";
import { CandidateProfileController } from "./candidate-profile.controller.js";
import { CandidateProfileRepository } from "./candidate-profile.repository.js";
import { CandidateProfileService } from "./candidate-profile.service.js";
import {
  CandidateEducationsController,
  CandidateExperiencesController,
  CandidateLanguagesController,
  CandidateSkillProposalsController,
  CandidateSkillsController,
} from "./candidate-sections.controller.js";
import { CandidateSectionsRepository } from "./candidate-sections.repository.js";
import { CandidateSectionsService } from "./candidate-sections.service.js";
import {
  CandidateVideoController,
  CandidateVideoSettingsController,
} from "./candidate-video.controller.js";
import { CandidateVideoRepository } from "./candidate-video.repository.js";
import { CandidateVideoService } from "./candidate-video.service.js";

/** Profil du candidat : profil de base (Lot 3.B) ; expériences, formations, compétences, langues (Lot 3.C) ;
 * photo et CV PDF (Lot 3.D) ; CV vidéo (Lot 3.E). */
@Module({
  imports: [AuthModule, MediaModule, StreamsModule],
  controllers: [
    CandidateProfileController,
    CandidateMediaController,
    CandidateVideoSettingsController,
    CandidateVideoController,
    CandidateVideoUploadsController,
    CandidateExperiencesController,
    CandidateEducationsController,
    CandidateSkillsController,
    CandidateSkillProposalsController,
    CandidateLanguagesController,
  ],
  providers: [
    VideoUploadsService,
    CandidateProfileRepository,
    CandidateProfileService,
    CandidateSectionsRepository,
    CandidateSectionsService,
    CandidateMediaRepository,
    CandidateMediaService,
    CandidateVideoRepository,
    CandidateVideoService,
  ],
  // Lectures et fichiers réutilisés par l'espace recruteur (Lot 4) : profil des candidats, stockage des médias.
  exports: [
    CandidateProfileRepository,
    CandidateSectionsRepository,
    CandidateMediaRepository,
    CandidateMediaService,
  ],
})
export class CandidateProfileModule {}
