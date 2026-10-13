import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { AuthRepository } from "./auth.repository.js";
import { AuthService } from "./auth.service.js";
import { MediaLinksController } from "./media-links.controller.js";
import { MediaLinksService } from "./media-links.js";
import { RolesGuard } from "./roles.guard.js";
import { SessionGuard } from "./session.guard.js";
import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";
import { VERIFICATION_SENDER, verificationSenderFor } from "./verification-sender.js";

/** Authentification interne (O-026, option A ; O-008 : mot de passe + code). */
@Module({
  controllers: [AuthController, MediaLinksController],
  providers: [
    AuthRepository,
    AuthService,
    SessionGuard,
    RolesGuard,
    MediaLinksService,
    // Codes : SMTP si configuré (D-058), sinon pilote journal (développement) ; SMS : O-005.
    {
      provide: VERIFICATION_SENDER,
      inject: [APP_CONFIG],
      useFactory: (config: ApiConfig) => verificationSenderFor(config),
    },
  ],
  // Exportés pour les futurs modules `/v1/candidate/*` (qui importent AuthModule et utilisent @CandidateOnly()).
  exports: [AuthService, SessionGuard, RolesGuard, MediaLinksService],
})
export class AuthModule {}
