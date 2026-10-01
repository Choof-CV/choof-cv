import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { ReferentialsController } from "./referentials.controller.js";
import { ReferentialsRepository } from "./referentials.repository.js";

/** Lecture des référentiels du LOT 08 (profil candidat et futures fonctionnalités MVP). */
@Module({
  imports: [AuthModule],
  controllers: [ReferentialsController],
  providers: [ReferentialsRepository],
})
export class ReferentialsModule {}
