import { localConsentDocuments } from "../identity/legal-documents.js";
import { AdminService } from "./admin/admin.service.js";
import { IdentityAdministrationStore } from "./identity-administration.store.js";
import { Inject, Injectable } from "@nestjs/common";
import type { Account } from "../speed-meetings/model.js";
import type { BusinessPort } from "../identity/business-port.js";
import { BusinessIdentityBridge } from "./business-identity-bridge.js";
import { NotificationsRepository } from "./notifications/notifications.repository.js";
import { notificationView } from "./notifications/notifications.service.js";
import { ErrorCode } from "./common/errors/problem-details.js";
import { ProblemException } from "./common/errors/problem.exception.js";
@Injectable()
export class BusinessFacade implements BusinessPort {
  constructor(
    @Inject(BusinessIdentityBridge) private readonly bridge: BusinessIdentityBridge,
    @Inject(AdminService) private readonly admin: AdminService,
    @Inject(IdentityAdministrationStore)
    private readonly currentIdentity: IdentityAdministrationStore,
    @Inject(NotificationsRepository) private readonly notificationsRepo: NotificationsRepository,
  ) {}
  async consentDocuments(language: "fr" | "ar") {
    const local = localConsentDocuments(language);
    const { rows } = await this.bridge.pool.query<{
      id: string;
      kind: string;
      title: string;
      body: string;
      version: number;
      body_sha256: string;
    }>(
      `SELECT v.id,v.kind,v.title,v.body,v.version,v.body_sha256 FROM content_pages p JOIN content_page_versions v ON v.kind=p.kind AND v.language=p.language AND v.version=p.version WHERE p.language=$1 AND p.published AND p.kind IN ('TERMS','PRIVACY','DATA_PROCESSING')`,
      [language],
    );
    return {
      items: local.items.map((doc) => {
        const published = rows.find((row) => row.kind === doc.kind);
        return published
          ? {
              ...doc,
              id: published.id,
              title: published.title,
              body: published.body,
              version: published.version,
              bodySha256: published.body_sha256,
            }
          : doc;
      }),
    };
  }
  async verifyCompany(
    actor: Account,
    ownerId: string,
    status: "verified" | "rejected",
    reason: string,
  ): Promise<{ ok: true }> {
    if (actor.role !== "admin") throw new ProblemException(403, ErrorCode.FORBIDDEN);
    await this.bridge.synchronize(actor);
    await this.currentIdentity.directory();
    const row = (
      await this.bridge.pool.query<{ company_id: string }>(
        "SELECT company_id FROM company_members WHERE user_id=$1 AND member_role='OWNER'",
        [ownerId],
      )
    ).rows[0];
    if (!row) throw new ProblemException(404, ErrorCode.NOT_FOUND);
    await this.admin.decideCompany(
      { userId: actor.id, role: "ADMIN" },
      row.company_id,
      status === "verified" ? "VERIFIED" : "REJECTED",
      reason,
    );
    return { ok: true };
  }
  async companyOwner(actor: Account) {
    const row = (
      await this.bridge.pool.query<{ owner_id: string }>(
        "SELECT o.user_id AS owner_id FROM company_members m JOIN company_members o ON o.company_id=m.company_id AND o.member_role='OWNER' WHERE m.user_id=$1",
        [actor.id],
      )
    ).rows[0];
    return { ownerId: row?.owner_id ?? actor.id, isOwner: !row || row.owner_id === actor.id };
  }
  async preferences(actor: Account) {
    await this.bridge.synchronize(actor);
    const row = (
      await this.bridge.pool.query(
        "SELECT preferred_language AS language,push_messages,push_invitations,push_speed_meetings FROM users WHERE id=$1",
        [actor.id],
      )
    ).rows[0];
    return {
      language: row.language as "fr" | "ar" | null,
      push: {
        messages: row.push_messages as boolean,
        invitations: row.push_invitations as boolean,
        speedMeetings: row.push_speed_meetings as boolean,
      },
    };
  }
  async setPreferences(
    actor: Account,
    input: {
      language: "fr" | "ar" | null;
      push: { messages: boolean; invitations: boolean; speedMeetings: boolean };
    },
  ) {
    await this.bridge.synchronize(actor);
    const schema = await this.bridge.identityDatabaseSchema();
    const client = await this.bridge.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE users SET preferred_language=$2,push_messages=$3,push_invitations=$4,push_speed_meetings=$5 WHERE id=$1",
        [
          actor.id,
          input.language,
          input.push.messages,
          input.push.invitations,
          input.push.speedMeetings,
        ],
      );
      if (input.language)
        await client.query(`UPDATE ${schema}.users SET language=$2 WHERE id=$1`, [
          actor.id,
          input.language,
        ]);
      await client.query(
        "UPDATE notifications SET push_status='NONE' WHERE user_id=$1 AND push_status='PENDING' AND ((type='MESSAGE' AND NOT $2) OR (type='INVITATION' AND NOT $3) OR (type='SPEED_MEETING' AND NOT $4))",
        [actor.id, input.push.messages, input.push.invitations, input.push.speedMeetings],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return input;
  }
  async publication(actor: Account) {
    await this.bridge.synchronize(actor);
    const row = (
      await this.bridge.pool.query(
        `SELECT (SELECT count(*)::int FROM job_offers j JOIN company_members m ON m.company_id=j.company_id WHERE m.user_id=$1 AND j.status='PUBLISHED' AND (j.closes_at IS NULL OR j.closes_at>now())) AS "openOffers",(SELECT unverified_max_open_offers FROM recruiter_settings WHERE id) AS "unverifiedMaxOpenOffers"`,
        [actor.id],
      )
    ).rows[0];
    return row;
  }
  async unread(actor: Account) {
    await this.bridge.synchronize(actor);
    const c = await this.notificationsRepo.unread(actor.id);
    return {
      unread: c.unread,
      unreadMessages: c.unread_messages,
      unreadSpeedMeetings: c.unread_speed_meetings,
    };
  }
  async cursor(actor: Account, id: string) {
    await this.bridge.synchronize(actor);
    return (
      (
        await this.bridge.pool.query<{ at: string; id: string }>(
          `SELECT id,to_char(notified_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at FROM notifications WHERE id=$1 AND user_id=$2`,
          [id, actor.id],
        )
      ).rows[0] ?? null
    );
  }
  async notifications(
    actor: Account,
    query: { before?: { at: string; id: string }; unreadOnly: boolean; limit: number },
  ) {
    const session = await this.bridge.synchronize(actor);
    const rows = await this.notificationsRepo.list(actor.id, {
      limit: query.limit,
      unreadOnly: query.unreadOnly,
      cursor: query.before,
    });
    return rows.map((row) => ({
      data: { ...notificationView(row, session.user.role) },
      sortAt: row.cursor_at,
    }));
  }
  async read(actor: Account, id: string) {
    const session = await this.bridge.synchronize(actor);
    if (!(await this.notificationsRepo.markRead(actor.id, id)))
      throw new ProblemException(404, ErrorCode.NOT_FOUND);
    const row = await this.notificationsRepo.find(actor.id, id);
    if (!row) throw new ProblemException(404, ErrorCode.NOT_FOUND);
    return { notification: { ...notificationView(row, session.user.role) } };
  }
  async readAll(actor: Account) {
    await this.bridge.synchronize(actor);
    await this.notificationsRepo.markAllRead(actor.id);
  }
}
