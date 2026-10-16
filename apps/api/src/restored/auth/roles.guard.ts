import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import type { Role } from "./auth.constants.js";
import type { AuthenticatedRequest } from "./session.guard.js";

/**
 * Métadonnée des rôles autorisés sur une route ou un contrôleur. La liste des rôles possibles est
 * `ROLES` (auth.constants.ts) : un nouveau rôle (ex. modérateur, LOT 11) s'y ajoute sans changer ce mécanisme.
 */
export const RolesMetadata = Reflector.createDecorator<readonly Role[]>();

/** Déclare les rôles autorisés : `@Roles("CANDIDATE")`. Déclaration de méthode prioritaire sur celle de classe. */
export function Roles(...roles: Role[]) {
  return RolesMetadata(roles);
}

/**
 * Contrôle de rôle, à placer APRÈS `SessionGuard` : le rôle est celui de la session, relu en base à chaque
 * requête par `SessionGuard` ; aucun rôle fourni par le client (corps, paramètres, en-têtes) n'est lu.
 * - pas de session : 401 UNAUTHORIZED (même réponse que `SessionGuard`) ;
 * - aucun rôle déclaré (ou liste vide) : 403 FORBIDDEN — refus par défaut ;
 * - rôle non autorisé : 403 FORBIDDEN, sans indiquer les rôles attendus.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const session = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
    if (session === undefined) {
      throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }
    const allowed = this.reflector.getAllAndOverride(RolesMetadata, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (allowed === undefined || !allowed.includes(session.user.role)) {
      throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
    }
    return true;
  }
}
