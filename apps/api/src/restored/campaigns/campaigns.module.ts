import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { MediaModule } from "../media/media.module.js";
import { CandidateProfileModule } from "../candidate-profile/candidate-profile.module.js";
import { CampaignMediaService } from "./campaign-media.service.js";
import {
  RecruiterCampaignsController,
  CandidateCampaignsController,
  AdminCampaignsController,
} from "./campaigns.controller.js";
import { CampaignsService } from "./campaigns.service.js";
@Module({
  imports: [AuthModule, MediaModule, CandidateProfileModule],
  controllers: [
    RecruiterCampaignsController,
    CandidateCampaignsController,
    AdminCampaignsController,
  ],
  providers: [CampaignsService, CampaignMediaService],
})
export class CampaignsModule {}
