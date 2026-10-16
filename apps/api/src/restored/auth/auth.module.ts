import { IdentityAdministrationStore } from "../identity-administration.store.js";
import { Module } from "@nestjs/common";
import { AuthService } from "./auth.service.js";
import { BusinessIdentityBridge } from "../business-identity-bridge.js";
import { SessionGuard } from "./session.guard.js";
import { RolesGuard } from "./roles.guard.js";
@Module({
  providers: [
    BusinessIdentityBridge,
    IdentityAdministrationStore,
    { provide: AuthService, useExisting: BusinessIdentityBridge },
    SessionGuard,
    RolesGuard,
  ],
  exports: [
    IdentityAdministrationStore,
    BusinessIdentityBridge,
    AuthService,
    SessionGuard,
    RolesGuard,
  ],
})
export class AuthModule {}
