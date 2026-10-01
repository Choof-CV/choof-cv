import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { AuthRepository } from "./auth.repository.js";
import { AuthService } from "./auth.service.js";
import { RolesGuard } from "./roles.guard.js";
import { SessionGuard } from "./session.guard.js";
import { JournalVerificationSender, VERIFICATION_SENDER } from "./verification-sender.js";

/** Authentification interne (O-026, option A ; O-008 : mot de passe + code). */
@Module({
  controllers: [AuthController],
  providers: [
    AuthRepository,
    AuthService,
    SessionGuard,
    RolesGuard,
    { provide: VERIFICATION_SENDER, useClass: JournalVerificationSender },
  ],
  // Exportés pour les futurs modules `/v1/candidate/*` (qui importent AuthModule et utilisent @CandidateOnly()).
  exports: [AuthService, SessionGuard, RolesGuard],
})
export class AuthModule {}
