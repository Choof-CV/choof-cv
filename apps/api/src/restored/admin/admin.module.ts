import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { MediaModule } from "../media/media.module.js";
import {
  AdminCompaniesController,
  AdminReportsController,
  AdminUsersController,
  AdminVideoCvsController,
} from "./admin.controller.js";
import { AdminRepository } from "./admin.repository.js";
import { AdminService } from "./admin.service.js";

/**
 * Administration et modération (Lot 3.K, CDC §10, §11) : comptes, entreprises, signalements, CV vidéo ; journal
 * des décisions. Routes `/v1/admin/*` réservées aux rôles ADMIN et MODERATOR (comptes créés par `db/staff.ts`).
 * Console web : apps/admin.
 */
@Module({
  imports: [AuthModule, MediaModule],
  controllers: [
    AdminUsersController,
    AdminCompaniesController,
    AdminReportsController,
    AdminVideoCvsController,
  ],
  providers: [AdminRepository, AdminService],
  exports: [AdminService],
})
export class AdminModule {}
