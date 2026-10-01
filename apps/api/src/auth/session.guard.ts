import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";
import type { Request } from "express";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { type AuthenticatedSession, AuthService } from "./auth.service.js";

export type AuthenticatedRequest = Request & { auth?: AuthenticatedSession };

const BEARER = /^Bearer (\S+)$/;

/** Exige `Authorization: Bearer <jeton>` valide ; sinon 401 UNAUTHORIZED (sans détail). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = BEARER.exec(request.headers.authorization ?? "")?.[1];
    const session = token === undefined ? null : await this.auth.authenticate(token);
    if (session === null) {
      throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }
    request.auth = session;
    return true;
  }
}

/** Session authentifiée par `SessionGuard`. */
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedSession => {
    const session = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
    if (session === undefined) {
      throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }
    return session;
  },
);
