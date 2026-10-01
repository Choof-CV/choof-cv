import { createParamDecorator, type ExecutionContext, HttpStatus } from "@nestjs/common";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import type { AuthenticatedRequest } from "./session.guard.js";

/**
 * Identité du recruteur connecté : UNIQUEMENT issue de la session authentifiée. Son entreprise est retrouvée par
 * le service à partir de ce compte (`company_members`), jamais d'un identifiant fourni par le client.
 */
export interface RecruiterIdentity {
  userId: string;
  sessionId: string;
}

/** 401 sans session ; 403 pour une session d'un autre rôle (défense en profondeur, en plus de `@RecruiterOnly()`). */
export function recruiterIdentityFrom(request: AuthenticatedRequest): RecruiterIdentity {
  const session = request.auth;
  if (session === undefined) {
    throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
  }
  if (session.user.role !== "RECRUITER") {
    throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
  }
  return { userId: session.user.id, sessionId: session.sessionId };
}

/** Paramètre de route standard des contrôleurs `/v1/recruiter/*` (avec `@RecruiterOnly()`). */
export const CurrentRecruiter = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RecruiterIdentity =>
    recruiterIdentityFrom(context.switchToHttp().getRequest<AuthenticatedRequest>()),
);
