import { applyDecorators, HttpStatus, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiResponse } from "@nestjs/swagger";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { PROBLEM_DETAILS_REF } from "../openapi/openapi.js";
import { Roles, RolesGuard } from "./roles.guard.js";
import { SessionGuard } from "./session.guard.js";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });

/**
 * Réserve un contrôleur `/v1/recruiter/*` aux comptes RECRUTEUR : session valide puis rôle `RECRUITER`. Ces routes
 * n'acceptent aucun identifiant d'entreprise ni de recruteur : elles agissent toujours sur l'entreprise du compte
 * de la session.
 */
export function RecruiterOnly() {
  return applyDecorators(
    UseGuards(SessionGuard, RolesGuard),
    Roles("RECRUITER"),
    ApiBearerAuth(),
    problem(
      HttpStatus.UNAUTHORIZED,
      "UNAUTHORIZED : session absente, invalide, expirée ou révoquée",
    ),
    problem(HttpStatus.FORBIDDEN, "FORBIDDEN : compte sans accès à cet espace"),
  );
}
