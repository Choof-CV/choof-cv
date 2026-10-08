import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import {
  RecruiterCampaignsController,
  CandidateCampaignsController,
  AdminCampaignsController,
} from "./campaigns.controller.js";
import { CampaignsService } from "./campaigns.service.js";
@Module({
  imports: [AuthModule],
  controllers: [
    RecruiterCampaignsController,
    CandidateCampaignsController,
    AdminCampaignsController,
  ],
  providers: [CampaignsService],
})
export class CampaignsModule {}
