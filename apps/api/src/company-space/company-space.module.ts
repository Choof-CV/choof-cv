import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { MediaModule } from "../media/media.module.js";
import { CandidateCompanySpaceController } from "./company-space.controller.js";
import { CompanySpaceRepository } from "./company-space.repository.js";
import { CompanySpaceService } from "./company-space.service.js";

/** Espace de l'entreprise vu par le candidat (Lot 9 consolidation, CDC §7.1, §9.4). */
@Module({
  imports: [AuthModule, MediaModule],
  controllers: [CandidateCompanySpaceController],
  providers: [CompanySpaceRepository, CompanySpaceService],
})
export class CompanySpaceModule {}
