import { createParamDecorator, type ExecutionContext, HttpStatus } from "@nestjs/common";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import type { AuthenticatedRequest } from "./session.guard.js";

/**
 * Identité du candidat connecté : UNIQUEMENT issue de la session authentifiée (relue en base par
 * `SessionGuard`). Aucun identifiant fourni par le client (chemin, paramètres, corps, en-têtes) n'y entre.
 */
export interface CandidateIdentity {
  /** Identifiant du compte candidat : propriétaire de toutes ses ressources. */
  userId: string;
  sessionId: string;
}

/**
 * Extrait l'identité du candidat de la requête authentifiée.
 * - pas de session : 401 UNAUTHORIZED ;
 * - session d'un autre rôle : 403 FORBIDDEN (défense en profondeur, en plus de `@CandidateOnly()`).
 */
export function candidateIdentityFrom(request: AuthenticatedRequest): CandidateIdentity {
  const session = request.auth;
  if (session === undefined) {
    throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
  }
  if (session.user.role !== "CANDIDATE") {
    throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
  }
  return { userId: session.user.id, sessionId: session.sessionId };
}

/**
 * Paramètre de route standard des contrôleurs `/v1/candidate/*` (avec `@CandidateOnly()`) :
 * `method(@CurrentCandidate() candidate: CandidateIdentity)`. Le propriétaire des ressources créées,
 * lues ou modifiées est toujours `candidate.userId`, jamais une valeur de la requête.
 */
export const CurrentCandidate = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CandidateIdentity =>
    candidateIdentityFrom(context.switchToHttp().getRequest<AuthenticatedRequest>()),
);

/**
 * Contrôle d'appartenance : renvoie la ressource si elle appartient au candidat connecté, sinon
 * 404 NOT_FOUND — la même réponse qu'une ressource inexistante, pour ne pas révéler l'existence
 * d'une ressource d'un autre candidat.
 *
 * Règle pour les futurs dépôts SQL : filtrer aussi par propriétaire dans la requête
 * (`WHERE id = $1 AND <colonne propriétaire> = $2`, avec `candidate.userId`) ; ce contrôle reste le
 * filet de sécurité commun avant toute lecture ou modification.
 */
export function ownedByCandidate<T>(
  resource: T | null | undefined,
  candidate: CandidateIdentity,
  ownerOf: (resource: T) => string,
): T {
  if (resource === null || resource === undefined || ownerOf(resource) !== candidate.userId) {
    throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
  }
  return resource;
}
