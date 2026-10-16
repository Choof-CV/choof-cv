import { IdentityAdministrationStore } from "../identity-administration.store.js";
import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { Preferences } from "./account.schemas.js";

type Queryable = pg.Pool | pg.PoolClient;

export interface DataRequestRow {
  id: string;
  user_id: string | null;
  user_role: "CANDIDATE" | "RECRUITER";
  kind: "EXPORT" | "DELETION";
  status: "PENDING" | "COMPLETED" | "CANCELLED";
  created_at: Date;
  handled_at: Date | null;
  note: string | null;
  email: string | null;
  phone: string | null;
}

/** Clés de stockage et empreintes : jamais exportées (identifiants internes, pas des données de la personne). */
const STRIP = `- 'video_key' - 'thumbnail_key' - 'cv_key' - 'attachment_key' - 'logo_key' - 'storage_key' - 'password_hash' - 'stream_key' - 'image_key' - 'subtitle_key'`;
const rows = (sql: string) => `COALESCE((SELECT json_agg(x) FROM (${sql}) x), '[]'::json)`;
const clean = (alias: string) => `(to_jsonb(${alias}) ${STRIP})`;

/**
 * Données d'un compte (§11 « export des données ») : compte, consentements, préférences et, selon le rôle, profil,
 * sections, CV vidéo (métadonnées), candidatures et leur historique, favoris, invitations, conversations et messages,
 * inscriptions aux Speed Meetings, notifications, signalements déposés ; recruteur : représentant, entreprise, offres,
 * profils enregistrés, invitations envoyées, conversations. Les notes internes de l'entreprise ne sont pas exportées
 * (O-014). Fichiers (vidéos, photo, CV PDF, pièces jointes) : métadonnées seulement.
 */
const CANDIDATE_SECTIONS = `
  'campaignEvents', ${rows("SELECT campaign_id, kind, occurred_at FROM professional_campaign_events WHERE user_id = $1 ORDER BY occurred_at")},
  'profile', (SELECT to_jsonb(p) FROM candidate_profiles p WHERE p.user_id = $1),
  'searchPreferences', (SELECT jsonb_build_object('sectorId', p.sector_id, 'remoteWork', p.remote_work, 'responsibilityLevelId', p.responsibility_level_id, 'educationDomainId', p.education_domain_id,
    'contractTypeIds', ARRAY(SELECT contract_type_id FROM candidate_contract_preferences c WHERE c.user_id = $1 ORDER BY contract_type_id))
    FROM candidate_search_preferences p WHERE p.user_id = $1),
  'mobilityRegions', ${rows("SELECT r.code, r.label_fr FROM candidate_mobility_regions m JOIN regions r ON r.id = m.region_id WHERE m.user_id = $1")},
  'experiences', ${rows("SELECT * FROM candidate_experiences WHERE user_id = $1 ORDER BY start_month")},
  'educations', ${rows("SELECT * FROM candidate_educations WHERE user_id = $1 ORDER BY start_year NULLS LAST")},
  'skills', ${rows("SELECT s.code, s.label_fr, cs.created_at FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id WHERE cs.user_id = $1")},
  'skillProposals', ${rows("SELECT label, status, created_at FROM candidate_skill_proposals WHERE user_id = $1")},
  'languages', ${rows("SELECT l.code, l.label_fr, cl.level FROM candidate_languages cl JOIN languages l ON l.id = cl.language_id WHERE cl.user_id = $1")},
  'media', ${rows(`SELECT ${clean("m")} AS item FROM candidate_media m WHERE m.user_id = $1`)},
  'videoCvs', ${rows(`SELECT ${clean("v")} AS item FROM video_cvs v WHERE v.user_id = $1 ORDER BY v.created_at`)},
  'applications', ${rows(`SELECT ${clean("a")} || jsonb_build_object('jobTitle', j.title, 'company', co.name,
      'history', ${rows("SELECT from_status, to_status, changed_at FROM application_status_history h WHERE h.application_id = a.id ORDER BY changed_at")})
    AS item FROM applications a JOIN job_offers j ON j.id = a.job_offer_id JOIN companies co ON co.id = j.company_id
    WHERE a.user_id = $1 ORDER BY a.created_at`)},
  'jobFavorites', ${rows("SELECT j.title, f.created_at FROM candidate_job_favorites f JOIN job_offers j ON j.id = f.job_offer_id WHERE f.user_id = $1")},
  'invitations', ${rows("SELECT i.kind, i.status, co.name AS company, i.message, i.interview_mode, i.interview_at, i.answer, i.created_at, i.responded_at FROM invitations i JOIN companies co ON co.id = i.company_id WHERE i.candidate_user_id = $1 ORDER BY i.created_at")},
  'speedMeetings', ${rows("SELECT m.title, co.name AS company, m.starts_at, r.status, r.attendance, CASE WHEN r.decision = 'TO_REVIEW' THEN NULL ELSE r.decision END AS decision, r.created_at FROM speed_meeting_registrations r JOIN speed_meetings m ON m.id = r.speed_meeting_id JOIN companies co ON co.id = m.company_id WHERE r.candidate_user_id = $1")},
  'urgentAlertsConsent', (SELECT jsonb_build_object('enabled', urgent_alerts_consent, 'since', urgent_alerts_consented_at) FROM candidate_profiles WHERE user_id = $1),
  'conversations', ${rows(`SELECT c.id, co.name AS company, c.created_at,
      ${rows(`SELECT ${clean("m")} AS item FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at`)} AS messages
    FROM conversations c JOIN companies co ON co.id = c.company_id WHERE c.candidate_user_id = $1`)}`;

const RECRUITER_SECTIONS = `
  'campaigns', ${rows("SELECT c.id, c.title, c.body, c.kind, c.sponsored, c.status, c.ends_at, c.criteria FROM professional_campaigns c JOIN company_members cm ON cm.company_id = c.company_id WHERE cm.user_id = $1 ORDER BY c.created_at")},
  'representative', (SELECT to_jsonb(m) FROM company_members m WHERE m.user_id = $1),
  'company', (SELECT ${clean("c")} FROM companies c JOIN company_members m ON m.company_id = c.id WHERE m.user_id = $1),
  'jobs', ${rows(`SELECT ${clean("j")} AS item FROM job_offers j JOIN company_members m ON m.company_id = j.company_id WHERE m.user_id = $1 ORDER BY j.created_at`)},
  'candidateFavorites', ${rows("SELECT f.candidate_user_id, f.created_at FROM recruiter_candidate_favorites f WHERE f.recruiter_user_id = $1")},
  'invitationsSent', ${rows("SELECT i.kind, i.status, i.candidate_user_id, i.message, i.created_at FROM invitations i WHERE i.recruiter_user_id = $1 ORDER BY i.created_at")},
  'speedMeetings', ${rows(`SELECT ${clean("s")} AS item FROM speed_meetings s WHERE s.created_by_user_id = $1 ORDER BY s.created_at`)},
  'conversations', ${rows(`SELECT c.id, c.candidate_user_id, c.created_at,
      ${rows(`SELECT ${clean("m")} AS item FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at`)} AS messages
    FROM conversations c JOIN company_members cm ON cm.company_id = c.company_id WHERE cm.user_id = $1`)}`;

const COMMON_SECTIONS = `
  'account', (SELECT jsonb_build_object('id', u.id, 'role', u.role, 'email', u.email, 'phone', u.phone,
     'status', u.status, 'preferredLanguage', u.preferred_language, 'verifiedAt', u.verified_at, 'createdAt', u.created_at)
     FROM users u WHERE u.id = $1),
  'consents', ${rows("SELECT c.consent_type, c.document_version, c.document_language, c.accepted_at, v.version AS document_revision, v.title AS document_title, v.published_at AS document_published_at, v.body_sha256 AS document_sha256 FROM user_consents c LEFT JOIN content_page_versions v ON v.id = c.content_page_version_id WHERE c.user_id = $1 ORDER BY c.accepted_at")},
  'notifications', ${rows("SELECT type, data, read_at, notified_at FROM notifications WHERE user_id = $1 ORDER BY notified_at")},
  'reportsFiled', ${rows("SELECT target_type, category, description, status, created_at FROM reports WHERE reporter_user_id = $1")},
  'dataRequests', ${rows("SELECT kind, status, created_at, handled_at FROM data_requests WHERE user_id = $1 ORDER BY created_at")}`;

/** Préférences, droits sur les données et demandes (Lot 10). Toute lecture est filtrée par le compte de la session. */
@Injectable()
export class AccountRepository {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(IdentityAdministrationStore)
    private readonly currentIdentity: IdentityAdministrationStore,
  ) {}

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

  async preferences(userId: string): Promise<Preferences | undefined> {
    const { rows: found } = await this.pool.query<Preferences>(
      `SELECT preferred_language AS language, json_build_object('messages', push_messages,
         'invitations', push_invitations, 'speedMeetings', push_speed_meetings) AS push
       FROM users WHERE id = $1`,
      [userId],
    );
    return found[0];
  }

  async setPreferences(userId: string, input: Preferences): Promise<void> {
    await this.pool.query(
      `UPDATE users SET preferred_language = $2, push_messages = $3, push_invitations = $4,
         push_speed_meetings = $5 WHERE id = $1`,
      [
        userId,
        input.language,
        input.push.messages,
        input.push.invitations,
        input.push.speedMeetings,
      ],
    );
  }

  /** Copie des données du compte (JSON), selon son rôle. */
  async export(
    userId: string,
    role: "CANDIDATE" | "RECRUITER",
    db: Queryable = this.pool,
  ): Promise<Record<string, unknown>> {
    const { rows: found } = await db.query<{ data: Record<string, unknown> }>(
      `SELECT json_build_object(${COMMON_SECTIONS}, ${role === "CANDIDATE" ? CANDIDATE_SECTIONS : RECRUITER_SECTIONS}) AS data`,
      [userId],
    );
    return found[0]?.data ?? {};
  }

  async insertRequest(
    db: Queryable,
    input: { userId: string; role: "CANDIDATE" | "RECRUITER"; kind: "EXPORT" | "DELETION" },
  ): Promise<DataRequestRow> {
    const { rows: found } = await db.query<DataRequestRow>(
      `INSERT INTO data_requests (user_id, user_role, kind, status, handled_at)
       VALUES ($1, $2, $3, CASE WHEN $3 = 'EXPORT' THEN 'COMPLETED' ELSE 'PENDING' END,
         CASE WHEN $3 = 'EXPORT' THEN now() END)
       RETURNING id, user_id, user_role, kind, status, created_at, handled_at, note, NULL::text AS email, NULL::text AS phone`,
      [input.userId, input.role, input.kind],
    );
    const row = found[0];
    if (row === undefined) throw new Error("demande non enregistrée");
    return row;
  }

  async lockUser(
    db: Queryable,
    userId: string,
  ): Promise<{ password_hash: string; status: string } | undefined> {
    const { rows: found } = await db.query<{ password_hash: string; status: string }>(
      "SELECT password_hash, status FROM users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    return found[0];
  }

  /** Suppression demandée : compte inactif, toutes les sessions révoquées, appareils push retirés. */
  async markDeletionPending(db: Queryable, userId: string): Promise<void> {
    await this.currentIdentity.status(db, userId, "deletion_pending");
    await db.query(
      "UPDATE users SET status = 'DELETION_PENDING', deletion_requested_at = now() WHERE id = $1",
      [userId],
    );
    await db.query(
      "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [userId],
    );
    await db.query("DELETE FROM push_devices WHERE user_id = $1", [userId]);
  }

  async requestsOf(userId: string): Promise<DataRequestRow[]> {
    const { rows: found } = await this.pool.query<DataRequestRow>(
      `SELECT id, user_id, user_role, kind, status, created_at, handled_at, note, NULL::text AS email,
         NULL::text AS phone
       FROM data_requests WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100`,
      [userId],
    );
    return found;
  }

  // Administration.

  async requests(query: {
    kind?: "EXPORT" | "DELETION";
    status?: "PENDING" | "COMPLETED" | "CANCELLED";
    limit: number;
    cursor?: { at: string; id: string };
  }): Promise<(DataRequestRow & { cursor_at: string; cursor_id: string })[]> {
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["TRUE"];
    if (query.kind !== undefined) conditions.push(`r.kind = ${add(query.kind)}`);
    if (query.status !== undefined) conditions.push(`r.status = ${add(query.status)}`);
    if (query.cursor !== undefined) {
      conditions.push(
        `(r.created_at, r.id) < (${add(query.cursor.at)}::timestamptz, ${add(query.cursor.id)}::uuid)`,
      );
    }
    const { rows: found } = await this.pool.query<
      DataRequestRow & { cursor_at: string; cursor_id: string }
    >(
      `SELECT r.id, r.user_id, r.user_role, r.kind, r.status, r.created_at, r.handled_at, r.note, u.email, u.phone,
         to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at, r.id AS cursor_id
       FROM data_requests r LEFT JOIN users u ON u.id = r.user_id
       WHERE ${conditions.join(" AND ")} ORDER BY r.created_at DESC, r.id DESC LIMIT $1`,
      params,
    );
    return found;
  }

  async findRequest(id: string): Promise<DataRequestRow | undefined> {
    const { rows: found } = await this.pool.query<DataRequestRow>(
      `SELECT r.id, r.user_id, r.user_role, r.kind, r.status, r.created_at, r.handled_at, r.note, u.email, u.phone
       FROM data_requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = $1`,
      [id],
    );
    return found[0];
  }

  async lockRequest(db: Queryable, id: string): Promise<DataRequestRow | undefined> {
    const { rows: found } = await db.query<DataRequestRow>(
      `SELECT id, user_id, user_role, kind, status, created_at, handled_at, note, NULL::text AS email,
         NULL::text AS phone FROM data_requests WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return found[0];
  }

  /** Annulation d'une demande de suppression (à la demande de l'utilisateur) : compte réactivé, décision tracée. */
  async cancelDeletion(
    db: Queryable,
    input: { id: string; userId: string; staffUserId: string; staffRole: string; reason: string },
  ): Promise<void> {
    await this.currentIdentity.status(db, input.userId, "active");
    await db.query(
      `UPDATE data_requests SET status = 'CANCELLED', handled_at = now(), handled_by_user_id = $2, note = $3
       WHERE id = $1`,
      [input.id, input.staffUserId, input.reason],
    );
    await db.query(
      `UPDATE users SET status = 'ACTIVE', deletion_requested_at = NULL
       WHERE id = $1 AND status = 'DELETION_PENDING'`,
      [input.userId],
    );
    await db.query(
      `INSERT INTO moderation_decisions (object_type, object_id, decision, reason, moderator_user_id, moderator_role)
       VALUES ('DATA_REQUEST', $1, 'REINSTATE', $2, $3, $4)`,
      [input.id, input.reason, input.staffUserId, input.staffRole],
    );
  }
}
