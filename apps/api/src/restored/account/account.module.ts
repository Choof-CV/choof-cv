import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { AccountController, AdminDataRequestsController } from "./account.controller.js";
import { AccountRepository } from "./account.repository.js";
import { AccountService } from "./account.service.js";
import { AccountErasureService } from "./account-erasure.service.js";
import { MediaModule } from "../media/media.module.js";

/** Compte de la session (Lot 10) : langue, copie des données, demande de suppression ; suivi par l'administration. */
@Module({
  imports: [AuthModule, MediaModule],
  controllers: [AccountController, AdminDataRequestsController],
  providers: [AccountRepository, AccountService, AccountErasureService],
})
export class AccountModule {}
