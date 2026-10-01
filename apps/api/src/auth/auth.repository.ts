import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { Role } from "./auth.constants.js";
import type { Identifier } from "./identifier.js";

export interface UserRow {
  id: string;
  role: Role;
  email: string | null;
  phone: string | null;
  password_hash: string;
  status: "PENDING_VERIFICATION" | "ACTIVE";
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
    input: { role: Role; identifier: Identifier; passwordHash: string },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO users (role, email, phone, password_hash) VALUES ($1, $2, $3, $4) RETURNING id`,
      [
        input.role,
        input.identifier.type === "EMAIL" ? input.identifier.value : null,
        input.identifier.type === "PHONE" ? input.identifier.value : null,
        input.passwordHash,
      ],
    );
    return rows[0]?.id ?? "";
  }

  /** Nouvelle inscription d'un compte jamais vérifié : rôle et mot de passe remplacés. */
  async resetPendingUser(
    db: Queryable,
    userId: string,
    input: { role: Role; passwordHash: string },
  ): Promise<void> {
    await db.query(
      `UPDATE users SET role = $2, password_hash = $3, failed_login_count = 0, locked_until = NULL
       WHERE id = $1 AND status = 'PENDING_VERIFICATION'`,
      [userId, input.role, input.passwordHash],
    );
  }

  async recordConsents(db: Queryable, userId: string, version: string): Promise<void> {
    await db.query(
      `INSERT INTO user_consents (user_id, consent_type, document_version)
       SELECT $1, consent_type, $2 FROM unnest(ARRAY['TERMS', 'PRIVACY', 'DATA_PROCESSING']) AS consent_type
       ON CONFLICT (user_id, consent_type, document_version) DO NOTHING`,
      [userId, version],
    );
  }

  /** Secondes à attendre avant un nouvel envoi de code (0 si possible immédiatement). */
  async resendWaitSeconds(db: Queryable, userId: string, cooldownSeconds: number): Promise<number> {
    const { rows } = await db.query<{ wait: number }>(
      `SELECT GREATEST(0, CEIL($2 - EXTRACT(EPOCH FROM (now() - max(created_at)))))::int AS wait
       FROM verification_codes WHERE user_id = $1 AND purpose = 'REGISTRATION'`,
      [userId, cooldownSeconds],
    );
    return rows[0]?.wait ?? 0;
  }

  /** Remplace le code d'inscription en cours : un seul code valide à la fois. */
  async replaceRegistrationCode(
    db: Queryable,
    input: { userId: string; channel: "EMAIL" | "SMS"; codeHash: string; ttlSeconds: number },
  ): Promise<void> {
    await db.query(
      `DELETE FROM verification_codes
       WHERE user_id = $1 AND purpose = 'REGISTRATION' AND consumed_at IS NULL`,
      [input.userId],
    );
    await db.query(
      `INSERT INTO verification_codes (user_id, purpose, channel, code_hash, expires_at)
       VALUES ($1, 'REGISTRATION', $2, $3, now() + make_interval(secs => $4))`,
      [input.userId, input.channel, input.codeHash, input.ttlSeconds],
    );
  }

  async currentRegistrationCode(db: Queryable, userId: string): Promise<CodeRow | null> {
    const { rows } = await db.query<CodeRow>(
      `SELECT id, code_hash, attempts, expires_at <= now() AS expired FROM verification_codes
       WHERE user_id = $1 AND purpose = 'REGISTRATION' AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [userId],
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

  async revokeSession(sessionId: string): Promise<void> {
    await this.pool.query(
      `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId],
    );
  }
}
