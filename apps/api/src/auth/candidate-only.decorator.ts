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
 * Réserve un contrôleur (ou une route) aux comptes CANDIDAT : session valide puis rôle `CANDIDATE`.
 * À appliquer au niveau de la classe de chaque contrôleur `/v1/candidate/*`. Ces routes n'acceptent aucun
 * identifiant de candidat : elles agissent toujours sur les ressources du compte de la session.
 */
export function CandidateOnly() {
  return applyDecorators(
    UseGuards(SessionGuard, RolesGuard),
    Roles("CANDIDATE"),
    ApiBearerAuth(),
    problem(
      HttpStatus.UNAUTHORIZED,
      "UNAUTHORIZED : session absente, invalide, expirée ou révoquée",
    ),
    problem(HttpStatus.FORBIDDEN, "FORBIDDEN : compte sans accès à cet espace"),
  );
}
