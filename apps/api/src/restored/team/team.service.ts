import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type pg from "pg";
import { BusinessIdentityBridge } from "../business-identity-bridge.js";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ErrorCode, codeForStatus } from "../common/errors/problem-details.js";
import { CompanyService } from "../recruiter/company.service.js";
import {
  RecruiterDiscoveryRepository,
  COLUMNS,
  JOINS,
  VISIBLE_TO_COMPANY,
  type DiscoveryRow,
} from "../recruiter/recruiter-discovery.repository.js";
import { view } from "../recruiter/recruiter-discovery.service.js";
import { CURSOR_AT, toPage } from "../candidate-jobs/pagination.js";
import type { PageQuery } from "../candidate-jobs/candidate-jobs.schemas.js";
import { TEAM_DELIVERY, type TeamDelivery } from "./team-delivery.js";

type InvitationRow = {
  id: string;
  company_id: string;
  company_name: string;
  email: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "REVOKED" | "EXPIRED";
  accepted_by: string | null;
  language: "fr" | "ar";
  created_at: Date;
  expires_at: Date;
  sent_at: Date | null;
};
export const invitationView = (r: InvitationRow) => ({
  id: r.id,
  companyName: r.company_name,
  email: r.email,
  status: r.status === "PENDING" && r.expires_at <= new Date() ? "EXPIRED" : r.status,
  createdAt: r.created_at.toISOString(),
  expiresAt: r.expires_at.toISOString(),
  delivery: r.sent_at ? "SENT" : "PENDING",
});
function fail(status: number, reason: string): never {
  throw new ProblemException(status, codeForStatus(status), {
    errors: [{ path: "team", code: reason }],
  });
}

/** Invitations liées à l'adresse vérifiée du compte ; aucune session ni coordonnée candidat partagée. */
@Injectable()
export class TeamService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private readonly logger = new Logger(TeamService.name);
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(BusinessIdentityBridge) private readonly bridge: BusinessIdentityBridge,
    @Inject(CompanyService) private readonly companies: CompanyService,
    @Inject(RecruiterDiscoveryRepository) private readonly discovery: RecruiterDiscoveryRepository,
    @Inject(TEAM_DELIVERY) private readonly delivery: TeamDelivery,
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
  ) {}
  onApplicationBootstrap() {
    if (this.config.backgroundJobsEnabled === false) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = true;
      void this.flushOutbox()
        .catch(() => this.logger.error("Team outbox unavailable"))
        .finally(() => {
          this.running = false;
        });
    }, 15_000);
    this.timer.unref();
  }
  onApplicationShutdown() {
    clearInterval(this.timer);
  }
  private async transaction<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }
  private async membership(recruiter: RecruiterIdentity, db: pg.Pool | pg.PoolClient = this.pool) {
    return (
      await db.query<{ company_id: string; member_role: "OWNER" | "MEMBER"; name: string }>(
        "SELECT m.company_id,m.member_role,c.name FROM company_members m JOIN companies c ON c.id=m.company_id WHERE m.user_id=$1",
        [recruiter.userId],
      )
    ).rows[0];
  }
  private async owner(recruiter: RecruiterIdentity, db: pg.PoolClient) {
    const companyId = await this.companies.requireActiveCompanyId(recruiter, db, true);
    await db.query("SELECT id FROM companies WHERE id=$1 FOR UPDATE", [companyId]);
    const member = await this.membership(recruiter, db);
    if (member?.member_role !== "OWNER") fail(403, "owner_required");
    return companyId;
  }
  private async emailOf(recruiter: RecruiterIdentity, db: pg.Pool | pg.PoolClient = this.pool) {
    return (
      (
        await db.query<{ email: string }>("SELECT lower(email) AS email FROM users WHERE id=$1", [
          recruiter.userId,
        ])
      ).rows[0]?.email ?? ""
    );
  }
  private async audit(
    db: pg.PoolClient,
    company: string,
    actor: string,
    action: string,
    subject: string,
  ) {
    await db.query(
      "INSERT INTO company_team_audit(company_id,actor_id,action,subject_id) VALUES($1,$2,$3,$4)",
      [company, actor, action, subject],
    );
  }
  async overview(recruiter: RecruiterIdentity) {
    const identitySchema = await this.bridge.identityDatabaseSchema();
    const email = await this.emailOf(recruiter);
    const member = await this.membership(recruiter);
    const received = (
      await this.pool.query<InvitationRow>(
        "SELECT i.*,c.name AS company_name FROM company_team_invitations i JOIN companies c ON c.id=i.company_id WHERE i.email=$1 AND i.status='PENDING' AND i.expires_at>now() AND c.verification_status NOT IN ('REJECTED','RESTRICTED') ORDER BY i.created_at DESC",
        [email],
      )
    ).rows.map(invitationView);
    if (!member) return { team: null, received };
    const members = (
      await this.pool.query<{ userId: string; name: string; role: "OWNER" | "MEMBER" }>(
        `SELECT m.user_id AS "userId",u.name,m.member_role AS role FROM company_members m JOIN ${identitySchema}.users u ON u.id=m.user_id WHERE m.company_id=$1 ORDER BY m.member_role DESC,m.created_at,m.user_id`,
        [member.company_id],
      )
    ).rows;
    const invitations =
      member.member_role === "OWNER"
        ? (
            await this.pool.query<InvitationRow>(
              "SELECT i.*,c.name AS company_name FROM company_team_invitations i JOIN companies c ON c.id=i.company_id WHERE i.company_id=$1 ORDER BY i.created_at DESC LIMIT 100",
              [member.company_id],
            )
          ).rows.map(invitationView)
        : [];
    return {
      team: { companyName: member.name, role: member.member_role, members, invitations },
      received,
    };
  }
  async invite(recruiter: RecruiterIdentity, input: { email: string; language: "fr" | "ar" }) {
    const id = await this.transaction(async (db) => {
      const companyId = await this.owner(recruiter, db);
      const already = await db.query(
        "SELECT 1 FROM company_members m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND lower(u.email)=$2",
        [companyId, input.email],
      );
      if (already.rowCount) fail(409, "already_member");
      const count =
        (
          await db.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM company_team_invitations WHERE company_id=$1 AND created_at>now()-interval '1 day'",
            [companyId],
          )
        ).rows[0]?.n ?? 0;
      if (count >= 50) fail(429, "daily_limit");
      await db.query(
        "UPDATE company_team_invitations SET status='EXPIRED' WHERE company_id=$1 AND email=$2 AND status='PENDING' AND expires_at<=now()",
        [companyId, input.email],
      );
      if (
        (
          await db.query(
            "SELECT 1 FROM company_team_invitations WHERE company_id=$1 AND email=$2 AND status='PENDING'",
            [companyId, input.email],
          )
        ).rowCount
      )
        fail(409, "already_invited");
      const row = (
        await db.query<{ id: string }>(
          "INSERT INTO company_team_invitations(company_id,invited_by,email,language) VALUES($1,$2,$3,$4) RETURNING id",
          [companyId, recruiter.userId, input.email, input.language],
        )
      ).rows[0];
      if (!row) throw new Error("Missing team invitation after insert");
      await this.audit(db, companyId, recruiter.userId, "INVITED", row.id);
      return row.id;
    });
    await this.flushOutbox(id);
    return { invitation: await this.sentInvitation(recruiter, id) };
  }
  private async sentInvitation(recruiter: RecruiterIdentity, id: string) {
    const row = (
      await this.pool.query<InvitationRow>(
        "SELECT i.*,c.name AS company_name FROM company_team_invitations i JOIN companies c ON c.id=i.company_id JOIN company_members m ON m.company_id=i.company_id WHERE i.id=$1 AND m.user_id=$2 AND m.member_role='OWNER'",
        [id, recruiter.userId],
      )
    ).rows[0];
    if (!row) fail(404, "not_found");
    return invitationView(row);
  }
  async resend(recruiter: RecruiterIdentity, id: string) {
    await this.transaction(async (db) => {
      const companyId = await this.owner(recruiter, db);
      const row = (
        await db.query(
          "SELECT * FROM company_team_invitations WHERE id=$1 AND company_id=$2 FOR UPDATE",
          [id, companyId],
        )
      ).rows[0];
      if (!row) fail(404, "not_found");
      if (row.status !== "PENDING" || row.expires_at <= new Date()) fail(409, "closed");
      if (row.delivery_requested_at > new Date(Date.now() - 60_000)) fail(429, "retry_later");
      await db.query(
        "UPDATE company_team_invitations SET sent_at=NULL,delivery_attempted_at=NULL,delivery_requested_at=now() WHERE id=$1",
        [id],
      );
      await this.audit(db, companyId, recruiter.userId, "RESENT", id);
    });
    await this.flushOutbox(id);
    return { invitation: await this.sentInvitation(recruiter, id) };
  }
  async revoke(recruiter: RecruiterIdentity, id: string) {
    await this.transaction(async (db) => {
      const companyId = await this.owner(recruiter, db);
      const row = (
        await db.query(
          "SELECT status FROM company_team_invitations WHERE id=$1 AND company_id=$2 FOR UPDATE",
          [id, companyId],
        )
      ).rows[0];
      if (!row) fail(404, "not_found");
      if (row.status === "REVOKED") return;
      if (row.status !== "PENDING") fail(409, "closed");
      await db.query("UPDATE company_team_invitations SET status='REVOKED' WHERE id=$1", [id]);
      await this.audit(db, companyId, recruiter.userId, "REVOKED", id);
    });
  }
  async respond(recruiter: RecruiterIdentity, id: string, accept: boolean) {
    const identitySchema = await this.bridge.identityDatabaseSchema();
    return this.transaction(async (db) => {
      // Même verrou que la création de fiche entreprise : un compte ne rejoint pas deux entreprises.
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,731016))", [
        recruiter.userId,
      ]);
      const email = await this.emailOf(recruiter, db);
      const initial = (
        await db.query<InvitationRow>(
          "SELECT i.*,c.name AS company_name FROM company_team_invitations i JOIN companies c ON c.id=i.company_id WHERE i.id=$1 AND i.email=$2",
          [id, email],
        )
      ).rows[0];
      if (!initial) fail(404, "not_found");
      await db.query("SELECT id FROM companies WHERE id=$1 FOR UPDATE", [initial.company_id]);
      const row = (
        await db.query<InvitationRow>(
          "SELECT i.*,c.name AS company_name FROM company_team_invitations i JOIN companies c ON c.id=i.company_id WHERE i.id=$1 AND i.email=$2 FOR UPDATE OF i",
          [id, email],
        )
      ).rows[0];
      if (!row) fail(404, "not_found");
      const member = await this.membership(recruiter, db);
      if (
        accept &&
        row.status === "ACCEPTED" &&
        row.accepted_by === recruiter.userId &&
        member?.company_id === row.company_id
      )
        return { invitation: invitationView(row) };
      if (!accept && row.status === "DECLINED") return { invitation: invitationView(row) };
      if (row.status !== "PENDING" || row.expires_at <= new Date()) fail(409, "closed");
      await this.companies.assertNotRestricted(row.company_id, db);
      if (accept) {
        if (member && member.company_id !== row.company_id) fail(409, "company_exists");
        const own = await db.query(
          "SELECT 1 FROM " + identitySchema + ".companies WHERE owner_id=$1 AND name<>''",
          [recruiter.userId],
        );
        if (own.rowCount && !member) fail(409, "company_exists");
        if (!member)
          await db.query(
            "INSERT INTO company_members(company_id,user_id,member_role) VALUES($1,$2,'MEMBER')",
            [row.company_id, recruiter.userId],
          );
      }
      const status = accept ? "ACCEPTED" : "DECLINED";
      await db.query("UPDATE company_team_invitations SET status=$2,accepted_by=$3 WHERE id=$1", [
        id,
        status,
        accept ? recruiter.userId : null,
      ]);
      await this.audit(db, row.company_id, recruiter.userId, status, id);
      return {
        invitation: invitationView({
          ...row,
          status,
          accepted_by: accept ? recruiter.userId : null,
        }),
      };
    });
  }
  async flushOutbox(id?: string) {
    // Un seul envoi concurrent ; réessai après une minute, jamais une invitation révoquée/expirée.
    for (let n = 0; n < (id ? 1 : 10); n++) {
      const found = await this.transaction(async (db) => {
        const row = (
          await db.query<InvitationRow>(
            "SELECT i.*,c.name AS company_name FROM company_team_invitations i JOIN companies c ON c.id=i.company_id WHERE i.status='PENDING' AND i.expires_at>now() AND i.sent_at IS NULL AND (i.delivery_attempted_at IS NULL OR i.delivery_attempted_at<now()-interval '1 minute') AND ($1::uuid IS NULL OR i.id=$1) AND c.verification_status NOT IN ('REJECTED','RESTRICTED') ORDER BY i.created_at LIMIT 1 FOR UPDATE OF i SKIP LOCKED",
            [id ?? null],
          )
        ).rows[0];
        if (!row) return false;
        await db.query(
          "UPDATE company_team_invitations SET delivery_attempted_at=now() WHERE id=$1",
          [row.id],
        );
        try {
          await this.delivery.send({
            id: row.id,
            to: row.email,
            companyName: row.company_name,
            expiresAt: row.expires_at.toISOString(),
            language: row.language,
          });
          await db.query("UPDATE company_team_invitations SET sent_at=now() WHERE id=$1", [row.id]);
        } catch {
          this.logger.warn("Team invitation delivery pending");
        }
        return true;
      });
      if (!found) break;
    }
  }
  async share(recruiter: RecruiterIdentity, videoCvId: string, note: string | null) {
    return this.transaction(async (db) => {
      const companyId = await this.companies.requireActiveCompanyId(recruiter, db, true);
      const candidate = await this.discovery.find(companyId, recruiter.userId, videoCvId, db);
      if (!candidate) throw new ProblemException(404, ErrorCode.NOT_FOUND);
      const row = (
        await db.query<{ id: string }>(
          "INSERT INTO company_candidate_shares(company_id,video_cv_id,shared_by,note) VALUES($1,$2,$3,$4) ON CONFLICT(company_id,video_cv_id) DO NOTHING RETURNING id",
          [companyId, videoCvId, recruiter.userId, note],
        )
      ).rows[0];
      if (row) await this.audit(db, companyId, recruiter.userId, "SHARED", row.id);
      return { shared: true };
    });
  }
  async shares(recruiter: RecruiterIdentity, page: PageQuery) {
    const companyId = await this.companies.requireActiveCompanyId(recruiter);
    const identitySchema = await this.bridge.identityDatabaseSchema();
    type Row = DiscoveryRow & {
      share_id: string;
      shared_at: Date;
      shared_by: string;
      shared_by_name: string;
      note: string | null;
      cursor_at: string;
      cursor_id: string;
    };
    const rows = (
      await this.pool.query<Row>(
        `SELECT ${COLUMNS},s.id AS share_id,s.created_at AS shared_at,s.shared_by,u.name AS shared_by_name,s.note,${CURSOR_AT("s.created_at")} AS cursor_at,s.id AS cursor_id FROM company_candidate_shares s JOIN video_cvs v ON v.id=s.video_cv_id ${JOINS} JOIN ${identitySchema}.users u ON u.id=s.shared_by WHERE s.company_id=$1 AND ${VISIBLE_TO_COMPANY("v", "p")} AND ($4::timestamptz IS NULL OR (s.created_at,s.id)<($4::timestamptz,$5::uuid)) ORDER BY s.created_at DESC,s.id DESC LIMIT $3`,
        [
          companyId,
          recruiter.userId,
          page.limit + 1,
          page.cursor?.at ?? null,
          page.cursor?.id ?? null,
        ],
      )
    ).rows;
    const member = await this.membership(recruiter);
    return toPage(rows, page.limit, (r) => ({
      id: r.share_id,
      candidate: view(r),
      note: r.note,
      sharedBy: r.shared_by_name,
      sharedAt: r.shared_at.toISOString(),
      canRemove: r.shared_by === recruiter.userId || member?.member_role === "OWNER",
    }));
  }
  async unshare(recruiter: RecruiterIdentity, id: string) {
    await this.transaction(async (db) => {
      const companyId = await this.companies.requireActiveCompanyId(recruiter, db, true);
      const row = (
        await db.query<{ shared_by: string }>(
          "SELECT shared_by FROM company_candidate_shares WHERE id=$1 AND company_id=$2 FOR UPDATE",
          [id, companyId],
        )
      ).rows[0];
      if (!row) fail(404, "not_found");
      if (
        row.shared_by !== recruiter.userId &&
        (await this.membership(recruiter, db))?.member_role !== "OWNER"
      )
        fail(403, "owner_required");
      await db.query("DELETE FROM company_candidate_shares WHERE id=$1", [id]);
      await this.audit(db, companyId, recruiter.userId, "UNSHARED", id);
    });
  }
}
