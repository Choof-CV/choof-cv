import { Inject, Injectable, HttpStatus } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { IdentityService } from "../identity/service.js";
import type { Account } from "../speed-meetings/model.js";
import { DATABASE_POOL } from "./database/database.module.js";
import type { AuthenticatedSession } from "./auth/auth.service.js";
import { ProblemException } from "./common/errors/problem.exception.js";
import { ErrorCode } from "./common/errors/problem-details.js";

/** Only the current opaque session can authorize restored business routes. */
@Injectable()
export class BusinessIdentityBridge {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(DATABASE_POOL) readonly pool: pg.Pool,
  ) {}
  async authenticate(token: string) {
    return this.synchronize(await this.identity.authenticate(`Bearer ${token}`));
  }
  identityDatabaseSchema() {
    return this.identity.db.schemaName();
  }
  async synchronize(actor: Account): Promise<AuthenticatedSession> {
    const user = (
      await this.identity.db.pool.query(
        "SELECT id,email,password_hash,role,verified_at,created_at,status FROM users WHERE id=$1",
        [actor.id],
      )
    ).rows[0];
    if (!user || user.status !== "active" || !user.verified_at)
      throw new ProblemException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    const email = user.email.toLowerCase();
    const role = user.role.toUpperCase() as AuthenticatedSession["user"]["role"];
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,731016))", [actor.id]);
      const existing = (
        await client.query(
          "SELECT id,email,role,status,verified_at,deletion_requested_at,suspended_at FROM users WHERE id=$1 OR lower(email)=$2 FOR UPDATE",
          [actor.id, email],
        )
      ).rows;
      if (
        existing.length &&
        (existing.length !== 1 ||
          existing[0].id !== actor.id ||
          existing[0].email?.toLowerCase() !== email ||
          existing[0].role !== role)
      )
        throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT);
      if (existing[0]?.status === "PENDING_VERIFICATION" && user.verified_at) {
        await client.query("UPDATE users SET status='ACTIVE',verified_at=$2 WHERE id=$1", [
          actor.id,
          user.verified_at,
        ]);
        existing[0].status = "ACTIVE";
        existing[0].verified_at = user.verified_at;
      }
      if (existing[0]?.deletion_requested_at)
        throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_DELETION_PENDING);
      if (
        existing[0] &&
        (existing[0].status !== "ACTIVE" || existing[0].suspended_at || !existing[0].verified_at)
      )
        throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_SUSPENDED);
      if (!existing.length)
        await client.query(
          "INSERT INTO users(id,email,role,password_hash,status,verified_at,created_at)VALUES($1,$2,$3,$4,'ACTIVE',$5,$6)",
          [actor.id, email, role, user.password_hash, user.verified_at, user.created_at],
        );
      await this.syncConsents(client, actor.id);
      if (role === "RECRUITER") await this.syncCompany(client, actor.id);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    // No alternate credentials/session are created. Selected business modules use only the user identity.
    return {
      sessionId: randomUUID(),
      user: {
        id: actor.id,
        role,
        email,
        phone: null,
        createdAt: user.created_at.toISOString(),
      },
    };
  }
  async syncConsents(client: pg.PoolClient, userId?: string) {
    const schema = await this.identityDatabaseSchema();
    await client.query(
      `INSERT INTO user_consents(user_id,consent_type,document_version,document_language,content_page_version_id,accepted_at)
      SELECT c.user_id,d.doc->>'kind',d.doc->>'version',d.doc->>'language',v.id,c.accepted_at
      FROM ${schema}.user_consents c JOIN users u ON u.id=c.user_id
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.document_snapshots,jsonb_build_array(
        jsonb_build_object('kind','TERMS','version',c.terms_version),
        jsonb_build_object('kind','PRIVACY','version',c.privacy_version),
        jsonb_build_object('kind','DATA_PROCESSING','version',c.privacy_version)))) d(doc)
      LEFT JOIN content_page_versions v ON v.id::text=d.doc->>'id' AND v.kind=d.doc->>'kind'
      WHERE ($1::uuid IS NULL OR c.user_id=$1)
      ON CONFLICT(user_id,consent_type,document_version) DO NOTHING`,
      [userId ?? null],
    );
  }
  async syncCompany(client: pg.PoolClient, userId: string) {
    const current = (
      await this.identity.db.pool.query("SELECT * FROM companies WHERE owner_id=$1", [userId])
    ).rows[0];
    if (!current?.name) return;
    const old = (
      await client.query(
        "SELECT c.id,c.verification_status,c.updated_at,m.member_role FROM companies c JOIN company_members m ON m.company_id=c.id WHERE m.user_id=$1 FOR UPDATE OF c",
        [userId],
      )
    ).rows;
    if (old[0]?.member_role === "MEMBER") return;
    if (old.length > 1) throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT);
    if (
      old[0]?.verification_status === "REJECTED" &&
      current.verification_status !== "rejected" &&
      old[0].updated_at > current.updated_at
    )
      return;
    if (
      old[0]?.verification_status === "RESTRICTED" &&
      current.verification_status !== "restricted"
    )
      throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, {
        errors: [{ path: "company", code: "restricted" }],
      });
    const id = old[0]?.id ?? randomUUID();
    const details = current.mobile_details as {
      sectorId?: string;
      cityId?: string;
      sizeRange?: string | null;
      websiteUrl?: string | null;
      socialUrls?: string[];
      representative?: {
        firstName?: string;
        lastName?: string;
        jobTitle?: string;
        professionalEmail?: string;
        professionalPhone?: string;
      };
    } | null;
    const rep = details?.representative;
    await client.query(
      `INSERT INTO companies(id,name,sector_id,city_id,size_range,description,website_url,social_urls,verification_status,verified_at,verification_reason)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
   ON CONFLICT(id) DO UPDATE SET name=$2,sector_id=COALESCE($3,companies.sector_id),city_id=COALESCE($4,companies.city_id),size_range=$5,description=$6,website_url=$7,social_urls=$8,verification_status=$9,verified_at=$10,verification_reason=$11`,
      [
        id,
        current.name,
        details?.sectorId ?? null,
        details?.cityId ?? null,
        details?.sizeRange ?? null,
        current.description || null,
        details?.websiteUrl ?? null,
        details?.socialUrls ?? [],
        current.verification_status.toUpperCase(),
        current.verified_at,
        current.verification_reason,
      ],
    );
    await client.query(
      `INSERT INTO company_members(company_id,user_id,member_role,first_name,last_name,job_title,professional_email,professional_phone)VALUES($1,$2,'OWNER',$3,$4,$5,$6,$7)
   ON CONFLICT(user_id) DO UPDATE SET first_name=COALESCE($3,company_members.first_name),last_name=COALESCE($4,company_members.last_name),job_title=COALESCE($5,company_members.job_title),professional_email=COALESCE($6,company_members.professional_email),professional_phone=COALESCE($7,company_members.professional_phone)`,
      [
        id,
        userId,
        rep?.firstName ?? null,
        rep?.lastName ?? null,
        rep?.jobTitle ?? null,
        rep?.professionalEmail ?? null,
        rep?.professionalPhone ?? null,
      ],
    );
  }
}
