import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import {
  AdminContentController,
  AdminJobsController,
  AdminReferentialsController,
  AdminSettingsController,
  AdminSkillProposalsController,
  AdminStatsController,
  BannersController,
  PublicContentController,
} from "./admin-platform.controller.js";
import { AdminPlatformRepository } from "./admin-platform.repository.js";
import { AdminPlatformService } from "./admin-platform.service.js";

/**
 * Administration de la plateforme (Lot 10, CDC §10) : statistiques, paramètres, référentiels, compétences proposées,
 * offres, contenus et communications ; contenus publics et versions minimales de l'application.
 */
@Module({
  imports: [AuthModule],
  controllers: [
    AdminStatsController,
    AdminSettingsController,
    AdminReferentialsController,
    AdminSkillProposalsController,
    AdminJobsController,
    AdminContentController,
    PublicContentController,
    BannersController,
  ],
  providers: [AdminPlatformRepository, AdminPlatformService],
})
export class AdminPlatformModule {}
