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
import { MediaLinksService } from "./media-links.js";

export type AuthenticatedRequest = Request & { auth?: AuthenticatedSession };

const BEARER = /^Bearer (\S+)$/;

/**
 * Exige `Authorization: Bearer <jeton>` valide, ou, pour la lecture d'un fichier privé, un lien signé à durée
 * limitée de cette session (`?link=`, `media-links`) ; sinon 401 UNAUTHORIZED (sans détail).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(MediaLinksService) private readonly links: MediaLinksService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = BEARER.exec(request.headers.authorization ?? "")?.[1];
    const session =
      token !== undefined ? await this.auth.authenticate(token) : await this.fromLink(request);
    if (session === null) {
      throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }
    request.auth = session;
    return true;
  }

  /** Lien de fichier à durée limitée (`?link=`), seulement en lecture, pour l'adresse signée. */
  private async fromLink(request: AuthenticatedRequest): Promise<AuthenticatedSession | null> {
    const link = request.query["link"];
    if (request.method !== "GET" || typeof link !== "string") return null;
    const path = request.originalUrl.split("?")[0] ?? "";
    const sessionId = await this.links.verify(link, path);
    return sessionId === null ? null : this.auth.authenticateSession(sessionId);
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
