import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import { TeamService } from "./team.service.js";
import { TeamController } from "./team.controller.js";
@Module({
  imports: [AuthModule, RecruiterModule],
  controllers: [TeamController],
  providers: [TeamService],
})
export class TeamModule {}
