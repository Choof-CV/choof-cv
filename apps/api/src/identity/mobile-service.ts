import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Account, Meeting, MeetingState } from "../speed-meetings/model.js";
type Notice = MeetingState["notices"][number];
import { ProblemException } from "../common/errors/problem.exception.js";
import { codeForStatus } from "../common/errors/problem-details.js";
import { IdentityService } from "./service.js";
import { inspectPhoto, stripJpegMetadata } from "./file-inspection.js";
import type { BusinessPort } from "./business-port.js";

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) => ![...value].some((c) => (c.codePointAt(0) ?? 0) < 32 || c.codePointAt(0) === 127),
    );
function fail(status: number, reason: string): never {
  const issues: Record<string, { path: string; code: string }> = {
    COMPANY_ALREADY_EXISTS: { path: "company", code: "company_exists" },
    COMPANY_REQUIRED: { path: "company", code: "required" },
    REFERENCE_UNAVAILABLE: { path: "reference", code: "unknown_or_inactive" },
    INVALID_CURSOR: { path: "cursor", code: "invalid" },
  };
  throw new ProblemException(status, codeForStatus(status), {
    reason,
    ...(issues[reason] ? { errors: [issues[reason]] } : {}),
  });
}
const url = z
  .string()
  .max(300)
  .url()
  .refine((value) => value.startsWith("https://"));
export const mobileCompanySchema = z.strictObject({
  name: line(150),
  sectorId: z.uuid(),
  cityId: z.uuid(),
  sizeRange: z.enum(["SIZE_1_9", "SIZE_10_49", "SIZE_50_249", "SIZE_250_PLUS"]).nullable(),
  description: z.string().trim().min(1).max(3000),
  websiteUrl: url.nullable(),
  socialUrls: z.array(url).max(5),
  representative: z.strictObject({
    firstName: line(100),
    lastName: line(100),
    jobTitle: line(100),
    professionalEmail: z.email().max(254),
    professionalPhone: z.string().regex(/^(?:\+[1-9]\d{7,14}|0[5-7]\d{8})$/),
  }),
});
export const referenceKinds = {
  regions: "regions",
  cities: "cities",
  occupations: "occupations",
  skills: "skills",
  languages: "languages",
  "education-levels": "education_levels",
  "contract-types": "contract_types",
  sectors: "sectors",
  "responsibility-levels": "responsibility_levels",
  "education-domains": "education_domains",
} as const;
export const referenceQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  regionId: z.uuid().optional(),
  parentId: z.uuid().optional(),
  kind: z.enum(["FAMILY", "OCCUPATION"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const notificationQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  unreadOnly: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
type RefData = {
  code: string;
  label_fr: string;
  label_ar: string;
  sort_order: number;
  region_id?: string;
  parent_id?: string;
  kind?: string;
  status?: string;
};
const label = (id: string, data: RefData) => ({
  id,
  code: data.code,
  labelFr: data.label_fr,
  labelAr: data.label_ar,
});
export function mobileNotification(notice: Notice, meeting: Meeting) {
  const kinds = {
    urgent: "ALERT",
    invitation: "INVITATION",
    confirmed: "PROMOTED",
    promoted: "PROMOTED",
    reminder: "REMINDER_SLOT",
    opening_reminder: "REMINDER_EVENT",
    called: "CALLED",
    decision: "DECISION",
    cancelled: "CANCELLED",
  } as const;
  const decision = meeting.registrations?.find(
    (item) => item.candidateId === notice.accountId,
  )?.decision;
  const decisions = {
    shortlisted: "SHORTLISTED",
    follow_up: "FURTHER_INTERVIEW",
    hired: "HIRED",
    rejected: "REJECTED",
    review: "TO_REVIEW",
  } as const;
  return {
    id: notice.id,
    type: "SPEED_MEETING",
    read: notice.read,
    createdAt: notice.createdAt,
    count: null,
    status: null,
    invitationKind: null,
    target: {
      conversationId: null,
      applicationId: null,
      invitationId: null,
      videoCvId: null,
      reportId: null,
      speedMeetingId: notice.meetingId,
      jobOfferId: null,
    },
    jobTitle: null,
    companyName: meeting.company,
    candidateName: null,
    speedMeeting: {
      kind: kinds[notice.kind],
      title: meeting.title,
      startsAt: meeting.startsAt,
      urgent: meeting.urgent,
      decision: decision ? decisions[decision] : null,
    },
    announcement: null,
    removalReason: null,
    skillProposal: null,
  };
}
export class MobileService {
  constructor(
    private readonly identity: IdentityService,
    private readonly business?: BusinessPort,
  ) {}
  private get db() {
    return this.identity.db;
  }
  private recruiter(actor: Account) {
    if (actor.role !== "recruiter") fail(403, "RECRUITER_REQUIRED");
  }
  async references(kind: keyof typeof referenceKinds, query: z.infer<typeof referenceQuerySchema>) {
    const table = referenceKinds[kind];
    const { rows } = await this.db.pool.query<{ id: string; data: RefData }>(
      `SELECT r.id,r.data FROM mobile_referentials r WHERE r.kind=$1 AND r.active
   AND ($2::text IS NULL OR position(lower($2) in lower(r.data->>'label_fr'))>0 OR position($2 in r.data->>'label_ar')>0 OR position(lower($2) in lower(r.data->>'code'))>0)
   AND ($3::text IS NULL OR r.data->>'region_id'=$3) AND ($4::text IS NULL OR r.data->>'parent_id'=$4) AND ($5::text IS NULL OR r.data->>'kind'=$5)
   AND (r.kind<>'skills' OR r.data->>'status'='APPROVED')
   AND (r.kind<>'cities' OR EXISTS(SELECT 1 FROM mobile_referentials p WHERE p.kind='regions' AND p.active AND p.id::text=r.data->>'region_id'))
   AND (r.kind<>'occupations' OR r.data->>'parent_id' IS NULL OR EXISTS(SELECT 1 FROM mobile_referentials p WHERE p.kind='occupations' AND p.active AND p.id::text=r.data->>'parent_id'))
   ORDER BY (r.data->>'sort_order')::int,r.data->>'label_fr',r.id LIMIT $6`,
      [
        table,
        query.q ?? null,
        query.regionId ?? null,
        query.parentId ?? null,
        query.kind ?? null,
        query.limit,
      ],
    );
    return {
      items: rows.map(({ id, data }) => ({
        ...label(id, data),
        sortOrder: data.sort_order,
        ...(table === "cities" ? { regionId: data.region_id } : {}),
        ...(table === "occupations" ? { kind: data.kind, parentId: data.parent_id ?? null } : {}),
      })),
    };
  }
  private async companyAccess(actor: Account) {
    return this.business ? this.business.companyOwner(actor) : { ownerId: actor.id, isOwner: true };
  }
  private async requireCompanyOwner(actor: Account) {
    const access = await this.companyAccess(actor);
    if (!access.isOwner) fail(403, "TEAM_OWNER_REQUIRED");
    return access;
  }
  async company(actor: Account) {
    this.recruiter(actor);
    const access = await this.companyAccess(actor);
    const row = (
      await this.db.pool.query(
        `SELECT c.*,u.created_at FROM companies c JOIN users u ON u.id=c.owner_id WHERE c.owner_id=$1`,
        [access.ownerId],
      )
    ).rows[0];
    if (!row || !row.name) return { company: null };
    const details = row.mobile_details as z.infer<typeof mobileCompanySchema> | null;
    const ref = async (kind: string, id: string | undefined) => {
      if (!id) return null;
      const r = (
        await this.db.pool.query<{ id: string; data: RefData }>(
          "SELECT id,data FROM mobile_referentials WHERE kind=$1 AND id=$2",
          [kind, id],
        )
      ).rows[0];
      return r
        ? { ...label(r.id, r.data), ...(kind === "cities" ? { regionId: r.data.region_id } : {}) }
        : null;
    };
    const [sector, city] = await Promise.all([
      ref("sectors", details?.sectorId),
      ref("cities", details?.cityId),
    ]);
    return {
      company: {
        id: row.owner_id,
        membershipRole: access.isOwner ? "OWNER" : "MEMBER",
        name: row.name,
        sector,
        city,
        sizeRange: details?.sizeRange ?? null,
        description: row.description || null,
        websiteUrl: details?.websiteUrl ?? null,
        socialUrls: details?.socialUrls ?? [],
        logo: row.logo_metadata ?? null,
        verificationStatus: row.verification_status.toUpperCase(),
        verifiedAt: row.verified_at?.toISOString() ?? null,
        verificationReason: row.verification_reason ?? null,
        representative: details?.representative ?? {
          firstName: null,
          lastName: null,
          jobTitle: row.representative_function || null,
          professionalEmail: null,
          professionalPhone: row.phone || null,
        },
        publication: this.business
          ? await this.business.publication(actor)
          : { openOffers: 0, unverifiedMaxOpenOffers: null },
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      },
    };
  }
  async saveCompany(actor: Account, input: z.infer<typeof mobileCompanySchema>, create: boolean) {
    this.recruiter(actor);
    input = {
      ...input,
      representative: {
        ...input.representative,
        professionalEmail: input.representative.professionalEmail.toLowerCase(),
        professionalPhone: input.representative.professionalPhone.replace(/^0/, "+212"),
      },
    };
    await this.db.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,731016))", [actor.id]);
      await this.requireCompanyOwner(actor);
      const existing = (
        await client.query(
          "SELECT name,verification_status FROM companies WHERE owner_id=$1 FOR UPDATE",
          [actor.id],
        )
      ).rows[0];
      if (existing?.verification_status === "restricted") fail(403, "COMPANY_RESTRICTED");
      if (create && existing?.name) fail(409, "COMPANY_ALREADY_EXISTS");
      if (!create && !existing?.name) fail(404, "COMPANY_REQUIRED");
      const refs = await client.query(
        `SELECT kind,id,data FROM mobile_referentials WHERE active AND ((kind='cities' AND id=$1 AND EXISTS (SELECT 1 FROM mobile_referentials p WHERE p.kind='regions' AND p.active AND p.id::text=mobile_referentials.data->>'region_id')) OR (kind='sectors' AND id=$2)) FOR SHARE`,
        [input.cityId, input.sectorId],
      );
      if (refs.rows.length !== 2) fail(400, "REFERENCE_UNAVAILABLE");
      const city = refs.rows.find((r) => r.kind === "cities").data.label_fr,
        sector = refs.rows.find((r) => r.kind === "sectors").data.label_fr;
      await client.query(
        `INSERT INTO companies(owner_id,name,city,sector,representative_function,phone,description,mobile_details) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT(owner_id) DO UPDATE SET name=$2,city=$3,sector=$4,representative_function=$5,phone=$6,description=$7,mobile_details=$8,
    verification_status='pending',verification_reason=NULL,verified_by=NULL,verified_at=NULL,updated_at=now()`,
        [
          actor.id,
          input.name,
          city,
          sector,
          input.representative.jobTitle,
          input.representative.professionalPhone,
          input.description,
          JSON.stringify(input),
        ],
      );
      await client.query(
        "INSERT INTO identity_audit(id,actor_id,subject_id,action) VALUES($1,$2,$2,'company_profile_updated')",
        [randomUUID(), actor.id],
      );
    });
    return this.company(actor);
  }
  async unread(actor: Account) {
    const row = (
      await this.db.pool.query(
        `SELECT count(*)::int AS unread FROM live_notifications WHERE account_id=$1 AND NOT (data->>'read')::boolean`,
        [actor.id],
      )
    ).rows[0];
    const other = this.business
      ? await this.business.unread(actor)
      : { unread: 0, unreadMessages: 0, unreadSpeedMeetings: 0 };
    return {
      unread: row.unread + other.unread,
      unreadMessages: other.unreadMessages,
      unreadSpeedMeetings: row.unread + other.unreadSpeedMeetings,
    };
  }
  async uploadLogo(
    actor: Account,
    file: { buffer: Buffer; mimetype: string; originalname: string } | undefined,
  ) {
    this.recruiter(actor);
    await this.requireCompanyOwner(actor);
    if (!file) fail(422, "INVALID_IMAGE");
    if (file.buffer.length > 5 * 1024 * 1024) fail(413, "FILE_TOO_LARGE");
    const inspected = inspectPhoto(file.buffer, file.mimetype, file.originalname);
    if (!inspected.ok) fail(422, "INVALID_IMAGE");
    const bytes =
      inspected.value.mimeType === "image/jpeg" ? stripJpegMetadata(file.buffer) : file.buffer;
    const result = await this.db.pool.query(
      "UPDATE companies SET logo_bytes=$2,logo_metadata=$3,updated_at=now() WHERE owner_id=$1 AND name<>''",
      [
        actor.id,
        bytes,
        JSON.stringify({ ...inspected.value, updatedAt: new Date().toISOString() }),
      ],
    );
    if (!result.rowCount) fail(404, "COMPANY_REQUIRED");
    return this.company(actor);
  }
  async logo(actor: Account) {
    this.recruiter(actor);
    const row = (
      await this.db.pool.query("SELECT logo_bytes,logo_metadata FROM companies WHERE owner_id=$1", [
        (await this.companyAccess(actor)).ownerId,
      ])
    ).rows[0];
    if (!row?.logo_bytes) fail(404, "LOGO_NOT_FOUND");
    return { bytes: row.logo_bytes as Buffer, mime: row.logo_metadata.mimeType as string };
  }
  async removeLogo(actor: Account) {
    this.recruiter(actor);
    await this.requireCompanyOwner(actor);
    await this.db.pool.query(
      "UPDATE companies SET logo_bytes=NULL,logo_metadata=NULL,updated_at=now() WHERE owner_id=$1",
      [actor.id],
    );
  }
  async notifications(actor: Account, query: z.infer<typeof notificationQuerySchema>) {
    let before: { at: string; id: string } | undefined;
    if (query.cursor) {
      before =
        (
          await this.db.pool.query<{ at: string; id: string }>(
            `SELECT id,data->>'createdAt' AS at FROM live_notifications WHERE id=$1 AND account_id=$2`,
            [query.cursor, actor.id],
          )
        ).rows[0] ??
        (await this.business?.cursor(actor, query.cursor)) ??
        undefined;
      if (!before) fail(400, "INVALID_CURSOR");
    }
    const rows = (
      await this.db.pool.query<{ data: Notice; meeting: Meeting }>(
        `SELECT n.data,jsonb_set(e.data,'{registrations}',COALESCE((SELECT jsonb_agg(r.data) FROM live_registrations r WHERE r.event_id=e.id),'[]'::jsonb)) AS meeting FROM live_notifications n JOIN live_events e ON e.id=n.event_id WHERE n.account_id=$1
   AND ($2::boolean=false OR NOT (n.data->>'read')::boolean)
   AND ($3::timestamptz IS NULL OR ((n.data->>'createdAt')::timestamptz,n.id)<($3::timestamptz,$4::uuid))
   ORDER BY n.data->>'createdAt' DESC,n.id DESC LIMIT $5`,
        [
          actor.id,
          query.unreadOnly === "true",
          before?.at ?? null,
          before?.id ?? null,
          query.limit + 1,
        ],
      )
    ).rows;
    const other = this.business
      ? await this.business.notifications(actor, {
          before,
          unreadOnly: query.unreadOnly === "true",
          limit: query.limit,
        })
      : [];
    const combined = [
      ...rows.map((r) => ({
        data: mobileNotification(r.data, r.meeting),
        sortAt: r.data.createdAt.replace(/\.(\d{3})Z$/, ".$1000Z"),
      })),
      ...other,
    ].sort((a, b) => b.sortAt.localeCompare(a.sortAt) || b.data.id.localeCompare(a.data.id));
    const page = combined.slice(0, query.limit);
    return {
      items: page.map((r) => r.data),
      nextCursor: combined.length > query.limit ? (page.at(-1)?.data.id ?? null) : null,
    };
  }
  async readNotification(actor: Account, id: string) {
    const rows = await this.db.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(731012)");
      return (
        await client.query<{ data: Notice; meeting: Meeting }>(
          `WITH updated AS (UPDATE live_notifications SET data=jsonb_set(data,'{read}','true') WHERE account_id=$1 AND id=$2 RETURNING data,event_id) SELECT u.data,jsonb_set(e.data,'{registrations}',COALESCE((SELECT jsonb_agg(r.data) FROM live_registrations r WHERE r.event_id=e.id),'[]'::jsonb)) AS meeting FROM updated u JOIN live_events e ON e.id=u.event_id`,
          [actor.id, id],
        )
      ).rows;
    });
    if (!rows[0]) {
      if (this.business) return this.business.read(actor, id);
      fail(404, "NOTICE_NOT_FOUND");
    }
    return { notification: mobileNotification(rows[0].data, rows[0].meeting) };
  }
  async readAll(actor: Account) {
    await this.db.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(731012)");
      await client.query(
        "UPDATE live_notifications SET data=jsonb_set(data,'{read}','true') WHERE account_id=$1",
        [actor.id],
      );
    });
    await this.business?.readAll(actor);
  }
  async device(actor: Account, token: string, platform?: "IOS" | "ANDROID", sessionHash?: string) {
    if (platform)
      await this.db.transaction(async (client) => {
        if (!sessionHash) fail(401, "SESSION_REQUIRED");
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,731019))", [token]);
        await client.query("DELETE FROM mobile_devices WHERE token=$1 AND user_id<>$2", [
          token,
          actor.id,
        ]);
        await client.query(
          "INSERT INTO mobile_devices(user_id,token,platform,session_hash) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,token) DO UPDATE SET platform=$3,session_hash=$4,updated_at=now()",
          [actor.id, token, platform, sessionHash],
        );
      });
    else
      await this.db.pool.query("DELETE FROM mobile_devices WHERE user_id=$1 AND token=$2", [
        actor.id,
        token,
      ]);
  }
  async preferences(actor: Account) {
    if (!this.business) fail(503, "BUSINESS_UNAVAILABLE");
    return this.business.preferences(actor);
  }
  async setPreferences(
    actor: Account,
    input: {
      language: "fr" | "ar" | null;
      push: { messages: boolean; invitations: boolean; speedMeetings: boolean };
    },
  ) {
    if (!this.business) fail(503, "BUSINESS_UNAVAILABLE");
    return this.business.setPreferences(actor, input);
  }
}
