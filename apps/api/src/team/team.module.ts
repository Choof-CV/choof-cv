import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RecruiterModule } from "../recruiter/recruiter.module.js";
import { TeamController } from "./team.controller.js";
import { TeamRepository } from "./team.repository.js";
import { TeamService } from "./team.service.js";

/** Équipe de l'entreprise et partage de profils entre collègues (CDC §7.2). */
@Module({
  imports: [AuthModule, RecruiterModule],
  controllers: [TeamController],
  providers: [TeamRepository, TeamService],
})
export class TeamModule {}
