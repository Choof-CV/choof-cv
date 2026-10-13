import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { Role } from "./auth.constants.js";
import type { Identifier } from "./identifier.js";
import type { ConsentDocuments, consentSnapshotSchema } from "./auth.schemas.js";
import type { z } from "zod";
import { HttpStatus } from "@nestjs/common";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ErrorCode } from "../common/errors/problem-details.js";

export interface UserRow {
  id: string;
  role: Role;
  email: string | null;
  phone: string | null;
  password_hash: string;
  status: "PENDING_VERIFICATION" | "ACTIVE" | "SUSPENDED" | "DELETION_PENDING";
  created_at: Date;
  /** Secondes restantes de verrouillage (0 si le compte n'est pas verrouillé). */
  locked_seconds: number;
}

export interface CodeRow {
  id: string;
  code_hash: string;
  attempts: number;
  expired: boolean;
}

export interface SessionUserRow {
  session_id: string;
  id: string;
  role: Role;
  email: string | null;
  phone: string | null;
  created_at: Date;
}

type Queryable = pg.Pool | pg.PoolClient;
/** Usage d'un code : inscription (Lot 2) ou récupération du mot de passe (Lot 10, §9.2). */
export type CodePurpose = "REGISTRATION" | "PASSWORD_RESET";

/** Origine d'une inscription (§14, A14) : plateforme de l'application et code de source du lien. */
export interface SignupOrigin {
  platform: "ios" | "android" | null;
  source: string | null;
}

const USER_COLUMNS = `id, role, email, phone, password_hash, status, created_at,
  GREATEST(0, CEIL(EXTRACT(EPOCH FROM (locked_until - now()))))::int AS locked_seconds`;

/** Accès SQL de l'authentification. Toutes les dates sont calculées par PostgreSQL (une seule horloge). */
@Injectable()
export class AuthRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  /** Exécute `work` dans une transaction ; annulée en cas d'erreur. */
  async transaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findUser(identifier: Identifier, db: Queryable = this.pool): Promise<UserRow | null> {
    const column = identifier.type === "EMAIL" ? "email" : "phone";
    const { rows } = await db.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users WHERE ${column} = $1 FOR UPDATE`,
      [identifier.value],
    );
    return rows[0] ?? null;
  }

  async createPendingUser(
    db: Queryable,
    input: { role: Role; identifier: Identifier; passwordHash: string; origin: SignupOrigin },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO users (role, email, phone, password_hash, signup_platform, signup_source)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        input.role,
        input.identifier.type === "EMAIL" ? input.identifier.value : null,
        input.identifier.type === "PHONE" ? input.identifier.value : null,
        input.passwordHash,
        input.origin.platform,
        input.origin.source,
      ],
    );
    return rows[0]?.id ?? "";
  }

  /** Nouvelle inscription d'un compte jamais vérifié : rôle et mot de passe remplacés. */
  async resetPendingUser(
    db: Queryable,
    userId: string,
    input: { role: Role; passwordHash: string; origin: SignupOrigin },
  ): Promise<void> {
    await db.query(
      `UPDATE users SET role = $2, password_hash = $3, failed_login_count = 0, locked_until = NULL,
         signup_platform = $4, signup_source = $5
       WHERE id = $1 AND status = 'PENDING_VERIFICATION'`,
      [userId, input.role, input.passwordHash, input.origin.platform, input.origin.source],
    );
  }

  /** One database snapshot of the documents to display. No text or legal default is manufactured. */
  async consentSnapshots(
    language: "fr" | "ar",
    db: Queryable = this.pool,
  ): Promise<z.infer<typeof consentSnapshotSchema>[]> {
    const { rows } = await db.query<z.infer<typeof consentSnapshotSchema>>(
      `SELECT DISTINCT ON (v.kind) v.id, v.kind, v.language, v.version, v.title, v.body,
         v.body_sha256 AS "bodySha256"
       FROM content_pages p JOIN content_page_versions v
         ON v.kind = p.kind AND v.language = p.language AND v.version = p.version
       WHERE p.published AND p.kind IN ('TERMS','PRIVACY','DATA_PROCESSING') AND p.language IN ($1, 'fr')
       ORDER BY v.kind, (v.language = $1) DESC`,
      [language],
    );
    return rows;
  }

  /** Bind only to explicitly displayed immutable IDs, never the current page at registration. */
  async recordConsents(
    db: Queryable,
    userId: string,
    fallbackVersion: string,
    language: "fr" | "ar",
    documents?: ConsentDocuments,
  ): Promise<void> {
    const current = await this.consentSnapshots(language, db);
    const invalid = () =>
      new ProblemException(HttpStatus.CONFLICT, ErrorCode.VALIDATION_FAILED, {
        errors: [{ path: "consentDocuments", code: "displayed_version_required" }],
      });
    for (const kind of ["TERMS", "PRIVACY", "DATA_PROCESSING"] as const) {
      const id = documents?.[kind] ?? null;
      if (id === null && current.some((v) => v.kind === kind)) throw invalid();
      const { rows } = await db.query<{ id: string; language: string; version: number }>(
        "SELECT id, language, version FROM content_page_versions WHERE id = $1 AND kind = $2 AND language IN ($3, 'fr')",
        [id, kind, language],
      );
      const version = rows[0];
      if (id !== null && version === undefined) throw invalid();
      await db.query(
        `INSERT INTO user_consents (user_id, consent_type, document_version, document_language, content_page_version_id)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id, consent_type, document_version) DO NOTHING`,
        [
          userId,
          kind,
          version ? `${version.language}-v${version.version}` : fallbackVersion,
          version?.language ?? null,
          version?.id ?? null,
        ],
      );
    }
  }

  /** Secondes à attendre avant un nouvel envoi de code (0 si possible immédiatement). */
  async resendWaitSeconds(
    db: Queryable,
    userId: string,
    cooldownSeconds: number,
    purpose: CodePurpose = "REGISTRATION",
  ): Promise<number> {
    const { rows } = await db.query<{ wait: number }>(
      `SELECT GREATEST(0, CEIL($2 - EXTRACT(EPOCH FROM (now() - max(created_at)))))::int AS wait
       FROM verification_codes WHERE user_id = $1 AND purpose = $3`,
      [userId, cooldownSeconds, purpose],
    );
    return rows[0]?.wait ?? 0;
  }

  /** Remplace le code d'inscription en cours : un seul code valide à la fois. */
  async replaceRegistrationCode(
    db: Queryable,
    input: {
      userId: string;
      channel: "EMAIL" | "SMS";
      codeHash: string;
      ttlSeconds: number;
      purpose?: CodePurpose;
    },
  ): Promise<void> {
    const purpose = input.purpose ?? "REGISTRATION";
    await db.query(
      `DELETE FROM verification_codes WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
      [input.userId, purpose],
    );
    await db.query(
      `INSERT INTO verification_codes (user_id, purpose, channel, code_hash, expires_at)
       VALUES ($1, $5, $2, $3, now() + make_interval(secs => $4))`,
      [input.userId, input.channel, input.codeHash, input.ttlSeconds, purpose],
    );
  }

  async currentRegistrationCode(
    db: Queryable,
    userId: string,
    purpose: CodePurpose = "REGISTRATION",
  ): Promise<CodeRow | null> {
    const { rows } = await db.query<CodeRow>(
      `SELECT id, code_hash, attempts, expires_at <= now() AS expired FROM verification_codes
       WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [userId, purpose],
    );
    return rows[0] ?? null;
  }

  async recordCodeFailure(db: Queryable, codeId: string): Promise<number> {
    const { rows } = await db.query<{ attempts: number }>(
      `UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`,
      [codeId],
    );
    return rows[0]?.attempts ?? 0;
  }

  async activateUser(db: Queryable, userId: string, codeId: string): Promise<void> {
    await db.query(`UPDATE verification_codes SET consumed_at = now() WHERE id = $1`, [codeId]);
    await db.query(
      `UPDATE users SET status = 'ACTIVE', verified_at = now() WHERE id = $1 AND status = 'PENDING_VERIFICATION'`,
      [userId],
    );
  }

  /** Enregistre un échec de connexion ; verrouille le compte au-delà du seuil. */
  async recordLoginFailure(
    db: Queryable,
    userId: string,
    limits: { maxFailures: number; lockSeconds: number },
  ): Promise<void> {
    await db.query(
      `UPDATE users SET
         locked_until = CASE WHEN failed_login_count + 1 >= $2
                             THEN now() + make_interval(secs => $3) ELSE locked_until END,
         failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END
       WHERE id = $1`,
      [userId, limits.maxFailures, limits.lockSeconds],
    );
  }

  async resetLoginFailures(db: Queryable, userId: string): Promise<void> {
    await db.query(
      `UPDATE users SET failed_login_count = 0, locked_until = NULL
       WHERE id = $1 AND (failed_login_count <> 0 OR locked_until IS NOT NULL)`,
      [userId],
    );
  }

  async createSession(
    db: Queryable,
    input: { userId: string; tokenHash: string; ttlSeconds: number },
  ): Promise<Date> {
    const { rows } = await db.query<{ expires_at: Date }>(
      `INSERT INTO sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3)) RETURNING expires_at`,
      [input.userId, input.tokenHash, input.ttlSeconds],
    );
    return rows[0]?.expires_at ?? new Date(0);
  }

  /** Session valide (non révoquée, non expirée) d'un compte actif. */
  async findActiveSession(tokenHash: string): Promise<SessionUserRow | null> {
    const { rows } = await this.pool.query<SessionUserRow>(
      `SELECT s.id AS session_id, u.id, u.role, u.email, u.phone, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.status = 'ACTIVE'`,
      [tokenHash],
    );
    return rows[0] ?? null;
  }

  /** Même contrôle, par identifiant de session (liens de fichiers à durée limitée). */
  async findActiveSessionById(sessionId: string): Promise<SessionUserRow | null> {
    const { rows } = await this.pool.query<SessionUserRow>(
      `SELECT s.id AS session_id, u.id, u.role, u.email, u.phone, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.status = 'ACTIVE'`,
      [sessionId],
    );
    return rows[0] ?? null;
  }

  /**
   * Nouveau mot de passe (récupération, Lot 10) : code consommé, verrouillage levé, TOUTES les sessions du compte
   * révoquées (un appareil compromis perd l'accès).
   */
  async resetPassword(
    db: Queryable,
    input: { userId: string; codeId: string; passwordHash: string },
  ): Promise<void> {
    await db.query("UPDATE verification_codes SET consumed_at = now() WHERE id = $1", [
      input.codeId,
    ]);
    await db.query(
      `UPDATE users SET password_hash = $2, failed_login_count = 0, locked_until = NULL WHERE id = $1`,
      [input.userId, input.passwordHash],
    );
    await db.query(
      "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [input.userId],
    );
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.pool.query(
      `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId],
    );
  }
}
