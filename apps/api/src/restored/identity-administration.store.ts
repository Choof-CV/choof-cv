import { Inject, Injectable, HttpStatus } from "@nestjs/common";
import type pg from "pg";
import { IdentityService } from "../identity/service.js";
import { passwordMatches } from "../identity/crypto.js";
import { DATABASE_POOL } from "./database/database.module.js";
import { BusinessIdentityBridge } from "./business-identity-bridge.js";
import { ProblemException } from "./common/errors/problem.exception.js";
import { ErrorCode } from "./common/errors/problem-details.js";

/** Cross-schema mutations share the business transaction and current identity credentials. */
@Injectable()
export class IdentityAdministrationStore {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(BusinessIdentityBridge) private readonly bridge: BusinessIdentityBridge,
  ) {}
  private schema() {
    return this.identity.db.schemaName();
  }

  async directory(): Promise<void> {
    const schema = await this.schema();
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(`INSERT INTO users(id,email,password_hash,role,status,verified_at,created_at,preferred_language,identity_name,suspended_at,suspension_reason,deletion_requested_at)
      SELECT id,lower(email),password_hash,upper(role),
        CASE WHEN status='suspended' THEN 'SUSPENDED' WHEN status='deletion_pending' THEN 'DELETION_PENDING' WHEN verified_at IS NULL THEN 'PENDING_VERIFICATION' ELSE 'ACTIVE' END,
        verified_at,created_at,language,name,
        CASE WHEN status='suspended' THEN now() END, CASE WHEN status='suspended' THEN 'Suspension du compte' END,
        CASE WHEN status='deletion_pending' THEN now() END FROM ${schema}.users WHERE status <> 'deletion_pending' FOR SHARE
      ON CONFLICT(id) DO UPDATE SET identity_name=EXCLUDED.identity_name,
        verified_at=EXCLUDED.verified_at,
        status=CASE WHEN users.status='PENDING_VERIFICATION' AND EXCLUDED.status='ACTIVE' THEN 'ACTIVE' ELSE users.status END`);
      await this.bridge.syncConsents(db);
      const recruiters = await db.query<{ id: string }>(
        `SELECT id FROM ${schema}.users WHERE role='recruiter' AND status='active' AND verified_at IS NOT NULL`,
      );
      for (const { id } of recruiters.rows) await this.bridge.syncCompany(db, id);
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }

  async status(
    db: pg.PoolClient | pg.Pool,
    id: string,
    status: "active" | "suspended" | "deletion_pending",
  ) {
    const schema = await this.schema();
    await db.query(`UPDATE ${schema}.users SET status=$2 WHERE id=$1`, [id, status]);
    if (status !== "active") {
      await db.query(`DELETE FROM ${schema}.auth_sessions WHERE user_id=$1`, [id]);
      await db.query(`DELETE FROM ${schema}.mobile_devices WHERE user_id=$1`, [id]);
      await db.query(
        `UPDATE ${schema}.auth_challenges SET used_at=now() WHERE user_id=$1 AND used_at IS NULL`,
        [id],
      );
      await db.query(
        `UPDATE ${schema}.auth_outbox o SET encrypted_message='' FROM ${schema}.auth_challenges c WHERE c.id=o.id AND c.user_id=$1`,
        [id],
      );
    }
  }
  async confirmPassword(db: pg.PoolClient, id: string, password: string) {
    const schema = await this.schema();
    const user = (
      await db.query<{ password_hash: string; status: string }>(
        `SELECT password_hash,status FROM ${schema}.users WHERE id=$1 FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!user || user.status !== "active")
      throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    return passwordMatches(password, user.password_hash);
  }
  async company(db: pg.PoolClient | pg.Pool, id: string, status: string, reason: string | null) {
    const schema = await this.schema();
    await db.query(
      `UPDATE ${schema}.companies SET verification_status=lower($2),verification_reason=$3,
      verified_at=CASE WHEN $2='VERIFIED' THEN now() END,updated_at=now()
      WHERE owner_id IN(SELECT user_id FROM company_members WHERE company_id=$1 AND member_role='OWNER')`,
      [id, status, reason],
    );
  }
  async referential(db: pg.PoolClient | pg.Pool, table: string, id: string) {
    if (
      ![
        "regions",
        "cities",
        "sectors",
        "occupations",
        "skills",
        "contract_types",
        "languages",
        "education_levels",
        "responsibility_levels",
        "education_domains",
      ].includes(table)
    )
      throw new Error("Invalid referential");
    const schema = await this.schema();
    await db.query(
      `INSERT INTO ${schema}.mobile_referentials(kind,id,active,data)
      SELECT $1,id,is_active,to_jsonb(r) FROM ${table} r WHERE id=$2
      ON CONFLICT(kind,id) DO UPDATE SET active=EXCLUDED.active,data=EXCLUDED.data`,
      [table, id],
    );
  }
  async export(db: pg.PoolClient, id: string) {
    const schema = await this.schema();
    return (
      (
        await db.query<{ data: Record<string, unknown> }>(
          `SELECT jsonb_build_object(
      'identity',(SELECT jsonb_build_object('id',id,'email',email,'name',name,'role',role,'language',language,'createdAt',created_at,'verifiedAt',verified_at) FROM ${schema}.users WHERE id=$1),
      'identityConsents',COALESCE((SELECT jsonb_agg(jsonb_build_object('termsVersion',terms_version,'privacyVersion',privacy_version,'processing',processing,'acceptedAt',accepted_at,'documents',document_snapshots)) FROM ${schema}.user_consents WHERE user_id=$1),'[]'::jsonb),
      'legacyProfile',(SELECT to_jsonb(p)-'photo_bytes'-'cv_bytes' FROM ${schema}.candidate_profiles p WHERE user_id=$1),
      'legacyMeetingRegistrations',COALESCE((SELECT jsonb_agg(to_jsonb(r)) FROM ${schema}.live_registrations r WHERE candidate_id=$1),'[]'::jsonb)
    ) AS data`,
          [id],
        )
      ).rows[0]?.data ?? {}
    );
  }
  async erase(db: pg.PoolClient, id: string) {
    const schema = await this.schema();
    const hold = await db.query(
      `SELECT 1 WHERE EXISTS(SELECT 1 FROM ${schema}.live_registrations WHERE candidate_id=$1)
      OR EXISTS(SELECT 1 FROM ${schema}.live_audit WHERE actor_id=$1)
      OR EXISTS(SELECT 1 FROM ${schema}.live_events WHERE owner_id=$1)`,
      [id],
    );
    if (hold.rowCount)
      throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
        errors: [{ path: "erasure", code: "meeting_retention_review_required" }],
      });
    await db.query(`DELETE FROM ${schema}.live_notifications WHERE account_id=$1`, [id]);
    await db.query(`DELETE FROM ${schema}.users WHERE id=$1 AND status='deletion_pending'`, [id]);
  }
}
