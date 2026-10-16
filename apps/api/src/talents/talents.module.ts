import { Module } from "@nestjs/common";
import { CandidateProfileModule } from "../candidate-profile/candidate-profile.module.js";
import { MediaModule } from "../media/media.module.js";
import { StreamsModule } from "../media/streams/streams.module.js";
import { TalentsController } from "./talents.controller.js";
import { TalentsRepository } from "./talents.repository.js";
import { TalentsService } from "./talents.service.js";

/** Fil public des CV vidéo, visible sans compte (opt-in du candidat). */
@Module({
  imports: [MediaModule, StreamsModule, CandidateProfileModule],
  controllers: [TalentsController],
  providers: [TalentsRepository, TalentsService],
})
export class TalentsModule {}
