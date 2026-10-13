import { applyDecorators, HttpStatus, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiResponse } from "@nestjs/swagger";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { PROBLEM_DETAILS_REF } from "../openapi/openapi.js";
import type { StaffRole } from "./auth.constants.js";
import { Roles, RolesGuard } from "./roles.guard.js";
import { SessionGuard } from "./session.guard.js";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });

/**
 * Réserve un contrôleur `/v1/admin/*` aux comptes d'administration (Lot 3.K, CDC §10, §11) : session valide puis
 * rôle `ADMIN` ou `MODERATOR` selon la route. Candidats et recruteurs : 403, sans indiquer les rôles attendus.
 */
export function StaffOnly(...roles: StaffRole[]) {
  return applyDecorators(
    UseGuards(SessionGuard, RolesGuard),
    Roles(...roles),
    ApiBearerAuth(),
    problem(
      HttpStatus.UNAUTHORIZED,
      "UNAUTHORIZED : session absente, invalide, expirée ou révoquée",
    ),
    problem(HttpStatus.FORBIDDEN, "FORBIDDEN : compte sans accès à l'administration"),
  );
}
