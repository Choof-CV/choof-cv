import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { CandidateApplicationsRepository } from "./candidate-applications.repository.js";
import {
  CandidateApplicationsController,
  CandidateFavoritesController,
  CandidateJobsController,
} from "./candidate-jobs.controller.js";
import { CandidateJobsRepository } from "./candidate-jobs.repository.js";
import { CandidateJobsService } from "./candidate-jobs.service.js";

/** Recherche d'emploi, favoris et candidatures du candidat (Lot 3.F, CDC §6.4). */
@Module({
  imports: [AuthModule],
  controllers: [
    CandidateJobsController,
    CandidateFavoritesController,
    CandidateApplicationsController,
  ],
  providers: [CandidateJobsRepository, CandidateApplicationsRepository, CandidateJobsService],
})
export class CandidateJobsModule {}
