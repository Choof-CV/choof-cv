import { randomBytes } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { AUTH_LIMITS, LEGAL_DOCUMENTS_VERSION, type Role } from "./auth.constants.js";
import { AuthRepository, type SessionUserRow, type UserRow } from "./auth.repository.js";
import {
  generateSessionToken,
  generateVerificationCode,
  hashPassword,
  hashVerificationCode,
  sameHash,
  sha256,
  SESSION_TOKEN_PATTERN,
  verifyPassword,
} from "./credentials.js";
import { type Identifier, maskIdentifier } from "./identifier.js";
import { VERIFICATION_SENDER, type VerificationSender } from "./verification-sender.js";
import type { ConsentDocuments } from "./auth.schemas.js";

export interface UserView {
  id: string;
  role: Role;
  email: string | null;
  phone: string | null;
  createdAt: string;
}

export interface VerificationPending {
  verification: {
    channel: "EMAIL" | "SMS";
    destination: string;
    expiresInSeconds: number;
    resendAvailableInSeconds: number;
  };
}

export interface SessionGranted {
  session: { token: string; expiresAt: string };
  user: UserView;
}

export interface AuthenticatedSession {
  sessionId: string;
  user: UserView;
}

type VerifyOutcome =
  | { kind: "granted"; granted: SessionGranted }
  | { kind: "rejected"; code: ErrorCode; extensions: Record<string, unknown> };

type LoginOutcome =
  | { kind: "granted"; granted: SessionGranted }
  | { kind: "locked"; retryAfterSeconds: number }
  | { kind: "notVerified" }
  | { kind: "suspended" }
  | { kind: "deletionPending" }
  | { kind: "invalid" };

function toView(row: Pick<UserRow, "id" | "role" | "email" | "phone" | "created_at">): UserView {
  return {
    id: row.id,
    role: row.role,
    email: row.email,
    phone: row.phone,
    createdAt: row.created_at.toISOString(),
  };
}

const SIGNUP_SOURCE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** Code de source d'un lien d'inscription, normalisé ; toute autre valeur est ignorée (jamais enregistrée). */
export function signupSource(value: string | undefined): string | null {
  const code = value?.trim().toLowerCase();
  return code !== undefined && SIGNUP_SOURCE.test(code) ? code : null;
}

function channelOf(identifier: Identifier): "EMAIL" | "SMS" {
  return identifier.type === "EMAIL" ? "EMAIL" : "SMS";
}

function tooManyRequests(retryAfterSeconds: number): ProblemException {
  return new ProblemException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.TOO_MANY_REQUESTS, {
    retryAfterSeconds,
  });
}

/**
 * Parcours d'authentification MVP : inscription → code de vérification → session ; connexion par
 * identifiant + mot de passe ; session opaque révocable. Un compte = un rôle (A11).
 */
@Injectable()
export class AuthService {
  /** Empreinte de référence : une connexion sur un compte inconnu coûte autant qu'une vraie vérification. */
  private dummyHash: Promise<string> | undefined;

  constructor(
    @Inject(AuthRepository) private readonly repository: AuthRepository,
    @Inject(VERIFICATION_SENDER) private readonly sender: VerificationSender,
  ) {}

  async register(input: {
    role: Role;
    identifier: Identifier;
    password: string;
    /** Langue des textes affichés à l'inscription (repli : français). */
    language?: "fr" | "ar" | undefined;
    consentDocuments?: ConsentDocuments | undefined;
    /** Origine (§14, A14) : plateforme de l'application et code de source du lien d'inscription. */
    platform?: "ios" | "android" | null | undefined;
    source?: string | undefined;
  }): Promise<VerificationPending> {
    this.sender.ensureAvailable(channelOf(input.identifier));
    const passwordHash = await hashPassword(input.password);
    const code = generateVerificationCode();
    const origin = { platform: input.platform ?? null, source: signupSource(input.source) };

    await this.repository.transaction(async (db) => {
      const existing = await this.repository.findUser(input.identifier, db);
      let userId: string;
      if (existing === null) {
        userId = await this.repository.createPendingUser(db, { ...input, passwordHash, origin });
      } else if (existing.status !== "PENDING_VERIFICATION") {
        // Compte actif ou suspendu (Lot 3.K) : jamais remplacé par une nouvelle inscription.
        throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.IDENTIFIER_ALREADY_REGISTERED);
      } else {
        // Compte jamais vérifié : la nouvelle inscription le remplace (le code part au vrai titulaire).
        const wait = await this.repository.resendWaitSeconds(
          db,
          existing.id,
          AUTH_LIMITS.resendCooldownSeconds,
        );
        if (wait > 0) {
          throw tooManyRequests(wait);
        }
        userId = existing.id;
        await this.repository.resetPendingUser(db, userId, { ...input, passwordHash, origin });
      }
      await this.repository.recordConsents(
        db,
        userId,
        LEGAL_DOCUMENTS_VERSION,
        input.language ?? "fr",
        input.consentDocuments,
      );
      await this.repository.replaceRegistrationCode(db, {
        userId,
        channel: channelOf(input.identifier),
        codeHash: hashVerificationCode(userId, code),
        ttlSeconds: AUTH_LIMITS.codeTtlSeconds,
      });
    });

    return this.deliver(input.identifier, code);
  }

  consentSnapshots(language: "fr" | "ar") {
    return this.repository.consentSnapshots(language);
  }

  /** Nouvel envoi du code d'inscription. Réponse identique si le compte n'existe pas (pas d'énumération). */
  async resendCode(identifier: Identifier): Promise<VerificationPending> {
    this.sender.ensureAvailable(channelOf(identifier));
    const code = generateVerificationCode();
    const sent = await this.repository.transaction(async (db) => {
      const user = await this.repository.findUser(identifier, db);
      if (user?.status !== "PENDING_VERIFICATION") {
        return false;
      }
      const wait = await this.repository.resendWaitSeconds(
        db,
        user.id,
        AUTH_LIMITS.resendCooldownSeconds,
      );
      if (wait > 0) {
        throw tooManyRequests(wait);
      }
      await this.repository.replaceRegistrationCode(db, {
        userId: user.id,
        channel: channelOf(identifier),
        codeHash: hashVerificationCode(user.id, code),
        ttlSeconds: AUTH_LIMITS.codeTtlSeconds,
      });
      return true;
    });
    return sent ? this.deliver(identifier, code) : this.pending(identifier);
  }

  /** Vérifie le code : le compte devient actif et une session est ouverte. */
  async verify(identifier: Identifier, code: string): Promise<SessionGranted> {
    const outcome = await this.repository.transaction<VerifyOutcome>(async (db) => {
      const user = await this.repository.findUser(identifier, db);
      if (user?.status !== "PENDING_VERIFICATION") {
        return { kind: "rejected", code: ErrorCode.VERIFICATION_CODE_INVALID, extensions: {} };
      }
      const current = await this.repository.currentRegistrationCode(db, user.id);
      if (current === null || current.expired || current.attempts >= AUTH_LIMITS.codeMaxAttempts) {
        return { kind: "rejected", code: ErrorCode.VERIFICATION_CODE_EXPIRED, extensions: {} };
      }
      if (!sameHash(current.code_hash, hashVerificationCode(user.id, code))) {
        const attempts = await this.repository.recordCodeFailure(db, current.id);
        return {
          kind: "rejected",
          code: ErrorCode.VERIFICATION_CODE_INVALID,
          extensions: { remainingAttempts: Math.max(AUTH_LIMITS.codeMaxAttempts - attempts, 0) },
        };
      }
      await this.repository.activateUser(db, user.id, current.id);
      return { kind: "granted", granted: await this.openSession(db, user) };
    });
    // Les échecs sont levés hors transaction : le compteur d'essais est bien enregistré.
    if (outcome.kind === "rejected") {
      throw new ProblemException(HttpStatus.BAD_REQUEST, outcome.code, outcome.extensions);
    }
    return outcome.granted;
  }

  async login(identifier: Identifier, password: string): Promise<SessionGranted> {
    const outcome = await this.repository.transaction<LoginOutcome>(async (db) => {
      const user = await this.repository.findUser(identifier, db);
      if (user === null) {
        await verifyPassword(password, await this.referenceHash());
        return { kind: "invalid" };
      }
      if (user.locked_seconds > 0) {
        return { kind: "locked", retryAfterSeconds: user.locked_seconds };
      }
      if (!(await verifyPassword(password, user.password_hash))) {
        await this.repository.recordLoginFailure(db, user.id, {
          maxFailures: AUTH_LIMITS.loginMaxFailures,
          lockSeconds: AUTH_LIMITS.loginLockSeconds,
        });
        return { kind: "invalid" };
      }
      await this.repository.resetLoginFailures(db, user.id);
      // Compte suspendu par l'administration (§10) : refus annoncé seulement après un mot de passe correct.
      if (user.status === "SUSPENDED") {
        return { kind: "suspended" };
      }
      // Suppression du compte demandée (Lot 10, §11) : plus aucune session.
      if (user.status === "DELETION_PENDING") {
        return { kind: "deletionPending" };
      }
      // Mot de passe correct mais compte non vérifié : l'app propose la saisie du code.
      if (user.status !== "ACTIVE") {
        return { kind: "notVerified" };
      }
      return { kind: "granted", granted: await this.openSession(db, user) };
    });
    switch (outcome.kind) {
      case "granted":
        return outcome.granted;
      case "locked":
        throw tooManyRequests(outcome.retryAfterSeconds);
      case "notVerified":
        throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_NOT_VERIFIED);
      case "suspended":
        throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_SUSPENDED);
      case "deletionPending":
        throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_DELETION_PENDING);
      case "invalid":
        throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.INVALID_CREDENTIALS);
    }
  }

  // Récupération du mot de passe (Lot 10, §9.2 « récupération », §11).

  /**
   * Demande d'un code de réinitialisation : envoyé aux seuls comptes vérifiés et actifs ; réponse IDENTIQUE dans
   * tous les cas (compte inconnu, non vérifié, suspendu, délai entre deux envois) : aucune énumération des comptes.
   */
  async forgotPassword(identifier: Identifier): Promise<VerificationPending> {
    this.sender.ensureAvailable(channelOf(identifier));
    const code = generateVerificationCode();
    const sent = await this.repository.transaction(async (db) => {
      const user = await this.repository.findUser(identifier, db);
      if (user?.status !== "ACTIVE") return false;
      const wait = await this.repository.resendWaitSeconds(
        db,
        user.id,
        AUTH_LIMITS.resendCooldownSeconds,
        "PASSWORD_RESET",
      );
      if (wait > 0) return false;
      await this.repository.replaceRegistrationCode(db, {
        userId: user.id,
        channel: channelOf(identifier),
        codeHash: hashVerificationCode(user.id, code),
        ttlSeconds: AUTH_LIMITS.codeTtlSeconds,
        purpose: "PASSWORD_RESET",
      });
      return true;
    });
    return sent ? this.deliver(identifier, code, "PASSWORD_RESET") : this.pending(identifier);
  }

  /**
   * Nouveau mot de passe avec le code reçu : mêmes règles que le code d'inscription (durée, essais) ; toutes les
   * sessions du compte sont révoquées ; l'utilisateur se reconnecte.
   */
  async resetPassword(identifier: Identifier, code: string, password: string): Promise<void> {
    const passwordHash = await hashPassword(password);
    const outcome = await this.repository.transaction<
      { kind: "done" } | { kind: "rejected"; code: ErrorCode; extensions: Record<string, unknown> }
    >(async (db) => {
      const user = await this.repository.findUser(identifier, db);
      const current =
        user?.status === "ACTIVE"
          ? await this.repository.currentRegistrationCode(db, user.id, "PASSWORD_RESET")
          : null;
      if (user === null || current === null) {
        return { kind: "rejected", code: ErrorCode.VERIFICATION_CODE_INVALID, extensions: {} };
      }
      if (current.expired || current.attempts >= AUTH_LIMITS.codeMaxAttempts) {
        return { kind: "rejected", code: ErrorCode.VERIFICATION_CODE_EXPIRED, extensions: {} };
      }
      if (!sameHash(current.code_hash, hashVerificationCode(user.id, code))) {
        const attempts = await this.repository.recordCodeFailure(db, current.id);
        return {
          kind: "rejected",
          code: ErrorCode.VERIFICATION_CODE_INVALID,
          extensions: { remainingAttempts: Math.max(AUTH_LIMITS.codeMaxAttempts - attempts, 0) },
        };
      }
      await this.repository.resetPassword(db, {
        userId: user.id,
        codeId: current.id,
        passwordHash,
      });
      return { kind: "done" };
    });
    if (outcome.kind === "rejected") {
      throw new ProblemException(HttpStatus.BAD_REQUEST, outcome.code, outcome.extensions);
    }
  }

  /** Session associée à un jeton, ou `null` (jeton inconnu, révoqué, expiré, compte inactif). */
  async authenticate(token: string): Promise<AuthenticatedSession | null> {
    if (!SESSION_TOKEN_PATTERN.test(token)) {
      return null;
    }
    const row: SessionUserRow | null = await this.repository.findActiveSession(sha256(token));
    return row === null ? null : { sessionId: row.session_id, user: toView(row) };
  }

  /** Session encore valide désignée par un lien de fichier signé. */
  async authenticateSession(sessionId: string): Promise<AuthenticatedSession | null> {
    const row = await this.repository.findActiveSessionById(sessionId);
    return row === null ? null : { sessionId: row.session_id, user: toView(row) };
  }

  async logout(sessionId: string): Promise<void> {
    await this.repository.revokeSession(sessionId);
  }

  private async openSession(
    db: Parameters<AuthRepository["createSession"]>[0],
    user: Pick<UserRow, "id" | "role" | "email" | "phone" | "created_at">,
  ): Promise<SessionGranted> {
    const token = generateSessionToken();
    const expiresAt = await this.repository.createSession(db, {
      userId: user.id,
      tokenHash: sha256(token),
      ttlSeconds: AUTH_LIMITS.sessionTtlSeconds,
    });
    return { session: { token, expiresAt: expiresAt.toISOString() }, user: toView(user) };
  }

  private async deliver(
    identifier: Identifier,
    code: string,
    purpose: "REGISTRATION" | "PASSWORD_RESET" = "REGISTRATION",
  ): Promise<VerificationPending> {
    await this.sender.send({
      channel: channelOf(identifier),
      to: identifier.value,
      maskedTo: maskIdentifier(identifier),
      code,
      purpose,
    });
    return this.pending(identifier);
  }

  private pending(identifier: Identifier): VerificationPending {
    return {
      verification: {
        channel: channelOf(identifier),
        destination: maskIdentifier(identifier),
        expiresInSeconds: AUTH_LIMITS.codeTtlSeconds,
        resendAvailableInSeconds: AUTH_LIMITS.resendCooldownSeconds,
      },
    };
  }

  private referenceHash(): Promise<string> {
    this.dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
    return this.dummyHash;
  }
}
