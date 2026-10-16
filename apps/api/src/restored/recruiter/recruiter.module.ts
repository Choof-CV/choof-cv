import {
  PublicTalentsController,
  PublicTalentsRepository,
  PublicTalentsService,
} from "./public-talents.js";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { CandidateProfileModule } from "../candidate-profile/candidate-profile.module.js";
import { MediaModule } from "../media/media.module.js";
import { CompanyRepository } from "./company.repository.js";
import { CompanyService } from "./company.service.js";
import {
  RecruiterApplicationsController,
  RecruiterJobsController,
} from "./recruiter.controller.js";
import { RecruiterDiscoveryController } from "./recruiter-discovery.controller.js";
import { RecruiterDiscoveryRepository } from "./recruiter-discovery.repository.js";
import { RecruiterDiscoveryService } from "./recruiter-discovery.service.js";
import { RecruiterApplicationsRepository } from "./recruiter-applications.repository.js";
import { RecruiterApplicationsService } from "./recruiter-applications.service.js";
import { RecruiterJobsRepository } from "./recruiter-jobs.repository.js";
import { RecruiterJobsService } from "./recruiter-jobs.service.js";

/**
 * Espace recruteur : entreprise, offres, candidatures reçues (Lot 4 / 3.G, CDC §7.1, §7.4) ; fil de découverte des
 * candidats et favoris de profils (Lot 3.H, §7.2, §7.3).
 */
@Module({
  imports: [AuthModule, MediaModule, CandidateProfileModule],
  controllers: [
    PublicTalentsController,
    RecruiterJobsController,
    RecruiterApplicationsController,
    RecruiterDiscoveryController,
  ],
  providers: [
    PublicTalentsRepository,
    PublicTalentsService,
    CompanyRepository,
    CompanyService,
    RecruiterJobsRepository,
    RecruiterJobsService,
    RecruiterApplicationsRepository,
    RecruiterApplicationsService,
    RecruiterDiscoveryRepository,
    RecruiterDiscoveryService,
  ],
  // Invitations (Lot 3.I) : entreprise du recruteur et visibilité des candidats (mêmes règles que le fil).
  exports: [CompanyService, RecruiterDiscoveryRepository],
})
export class RecruiterModule {}
