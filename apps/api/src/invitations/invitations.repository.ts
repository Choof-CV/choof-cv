import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import {
  after,
  JOB_JOINS,
  JOB_SUMMARY_COLUMNS,
  type JobSummaryRow,
  OPEN_JOB,
} from "../candidate-jobs/candidate-jobs.repository.js";
import type { ApplicationStatus } from "../candidate-jobs/candidate-jobs.schemas.js";
import { CURSOR_AT } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { Queryable } from "../recruiter/company.repository.js";
import { VISIBLE_TO_COMPANY } from "../recruiter/recruiter-discovery.repository.js";
import type {
  CandidateInvitationsQuery,
  InterviewMode,
  InvitationKind,
  InvitationStatus,
  RecruiterInvitationsQuery,
} from "./invitations.schemas.js";

interface InvitationColumns {
  id: string;
  kind: InvitationKind;
  status: InvitationStatus;
  application_id: string | null;
  message: string | null;
  interview_mode: InterviewMode | null;
  interview_at: Date | null;
  interview_details: string | null;
  answer: string | null;
  responded_at: Date | null;
  cancelled_at: Date | null;
  expired_at: Date | null;
  created_at: Date;
}

export interface CandidateInvitationRow extends InvitationColumns {
  /** Propriétaire (contrôle d'appartenance) : jamais renvoyé. */
  candidate_user_id: string;
  job: JobSummaryRow;
}

export interface RecruiterInvitationRow extends InvitationColumns {
  job_id: string;
  job_title: string;
  application_status: ApplicationStatus | null;
  candidate_visible: boolean;
  first_name: string;
  last_name: string;
  headline: string | null;
  video_cv_id: string | null;
}

/** Invitation verrouillée pour une action (statut actuel). */
export interface LockedInvitation {
  id: string;
  kind: InvitationKind;
  status: InvitationStatus;
}

/**
 * Invitation en attente devenue sans objet (règle d'expiration, une seule définition) :
 * - postuler : offre clôturée, archivée ou date limite passée (une offre en pause n'expire pas l'invitation) ;
 * - entretien : date et heure proposées passées ;
 * - entretien, demande d'information : candidature retenue, refusée ou retirée.
 */
export const EXPIRED = (i: string) => `(${i}.status = 'PENDING' AND (
    (${i}.kind = 'APPLY' AND EXISTS (SELECT 1 FROM job_offers xj WHERE xj.id = ${i}.job_offer_id
      AND (xj.status IN ('CLOSED', 'ARCHIVED') OR (xj.closes_at IS NOT NULL AND xj.closes_at <= now()))))
    OR (${i}.kind = 'INTERVIEW' AND ${i}.interview_at <= now())
    OR (${i}.kind IN ('INTERVIEW', 'INFO_REQUEST') AND EXISTS (SELECT 1 FROM applications xa
      WHERE xa.id = ${i}.application_id AND xa.status IN ('HIRED', 'REJECTED', 'WITHDRAWN')))))`;

const COMMON = `i.id, i.kind, i.status, i.message, i.interview_mode, i.interview_at, i.interview_details,
    i.answer, i.responded_at, i.cancelled_at, i.expired_at, i.created_at`;

/** Invitations du candidat `$1` : offre résumée comme dans le fil candidat (Lot 3.F). */
const CANDIDATE_SELECT = (extra = "") => `SELECT ${COMMON}, i.candidate_user_id,
    COALESCE(i.application_id, (SELECT a.id FROM applications a WHERE a.invitation_id = i.id)) AS application_id,
    (SELECT row_to_json(summary) FROM (SELECT ${JOB_SUMMARY_COLUMNS} FROM job_offers j ${JOB_JOINS}
      WHERE j.id = i.job_offer_id) AS summary) AS job${extra}
  FROM invitations i`;

/**
 * Invitations de l'entreprise `$1`. Candidat affiché s'il est encore visible par l'entreprise (fil, Lot 3.H) ou lié
 * par une candidature non retirée. Alias : `p` (profil), `ap` (candidature liée).
 */
const RECRUITER_SELECT = (extra = "") => `SELECT ${COMMON}, j.id AS job_id, j.title AS job_title,
    ap.id AS application_id, ap.status AS application_status,
    p.first_name, p.last_name, p.headline,
    (SELECT v.id FROM video_cvs v WHERE v.user_id = p.user_id AND ${VISIBLE_TO_COMPANY("v", "p")}
      ORDER BY v.published_at DESC, v.id DESC LIMIT 1) AS video_cv_id,
    (ap.id IS NOT NULL AND ap.status <> 'WITHDRAWN') OR EXISTS (SELECT 1 FROM video_cvs v
      WHERE v.user_id = p.user_id AND ${VISIBLE_TO_COMPANY("v", "p")}) AS candidate_visible${extra}
  FROM invitations i
    JOIN job_offers j ON j.id = i.job_offer_id
    JOIN candidate_profiles p ON p.user_id = i.candidate_user_id
    LEFT JOIN applications ap ON ap.id = i.application_id
      OR (i.application_id IS NULL AND ap.invitation_id = i.id)`;

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/**
 * Invitations (Lot 3.I). Toute lecture est filtrée par le propriétaire issu de la session : l'entreprise du
 * recruteur (`company_id`) ou le candidat (`candidate_user_id`). Les invitations sans objet expirent avant chaque
 * lecture ou action (`expire`) : règle déterministe, en base.
 */

/** Invitation vue pour la visio intégrée (§9.3). */
export interface LiveTarget {
  id: string;
  kind: string;
  status: string;
  interview_mode: string | null;
  interview_at: Date | null;
}

@Injectable()
export class InvitationsRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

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

  /** Expire les invitations en attente devenues sans objet, d'une entreprise ou d'un candidat. */
  async expire(
    owner: { companyId: string } | { candidateUserId: string },
    db: Queryable = this.pool,
  ): Promise<void> {
    const [column, value] =
      "companyId" in owner
        ? ["company_id", owner.companyId]
        : ["candidate_user_id", owner.candidateUserId];
    await db.query(
      `UPDATE invitations i SET status = 'EXPIRED', expired_at = now()
       WHERE i.${column} = $1 AND ${EXPIRED("i")}`,
      [value],
    );
  }

  // Création (entreprise).

  /** Offre DE L'ENTREPRISE (verrouillée en lecture) et sa disponibilité ; `undefined` sinon. */
  async lockCompanyJob(
    db: Queryable,
    companyId: string,
    jobId: string,
  ): Promise<{ open: boolean } | undefined> {
    const { rows } = await db.query<{ open: boolean }>(
      `SELECT ${OPEN_JOB("j")} AS open FROM job_offers j WHERE j.id = $1 AND j.company_id = $2 FOR SHARE`,
      [jobId, companyId],
    );
    return rows[0];
  }

  /** Candidature existante du candidat à cette offre, quel que soit son statut. */
  async hasApplication(db: Queryable, candidateUserId: string, jobId: string): Promise<boolean> {
    const { rowCount } = await db.query(
      "SELECT 1 FROM applications WHERE user_id = $1 AND job_offer_id = $2",
      [candidateUserId, jobId],
    );
    return rowCount === 1;
  }

  /** Invitation à postuler en attente ou acceptée pour ce candidat et cette offre. */
  async hasOpenApplyInvitation(
    db: Queryable,
    candidateUserId: string,
    jobId: string,
  ): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM invitations WHERE candidate_user_id = $1 AND job_offer_id = $2 AND kind = 'APPLY'
         AND status IN ('PENDING', 'ACCEPTED')`,
      [candidateUserId, jobId],
    );
    return rowCount === 1;
  }

  /** Candidature reçue par l'entreprise (offre de l'entreprise), verrouillée ; `undefined` sinon. */
  async lockCompanyApplication(
    db: Queryable,
    companyId: string,
    applicationId: string,
  ): Promise<
    { id: string; user_id: string; job_offer_id: string; status: ApplicationStatus } | undefined
  > {
    const { rows } = await db.query<{
      id: string;
      user_id: string;
      job_offer_id: string;
      status: ApplicationStatus;
    }>(
      `SELECT a.id, a.user_id, a.job_offer_id, a.status FROM applications a
         JOIN job_offers j ON j.id = a.job_offer_id
       WHERE a.id = $1 AND j.company_id = $2 FOR SHARE OF a`,
      [applicationId, companyId],
    );
    return rows[0];
  }

  /** Blocage entre ce candidat et cette entreprise, dans un sens ou dans l'autre (Lot 3.J, §9.1). */
  async isBlocked(db: Queryable, candidateUserId: string, companyId: string): Promise<boolean> {
    const { rowCount } = await db.query(
      "SELECT 1 FROM blocks WHERE candidate_user_id = $1 AND company_id = $2 LIMIT 1",
      [candidateUserId, companyId],
    );
    return (rowCount ?? 0) > 0;
  }

  /** Invitation du même type déjà en attente sur cette candidature. */
  async hasPendingForApplication(
    db: Queryable,
    applicationId: string,
    kind: InvitationKind,
  ): Promise<boolean> {
    const { rowCount } = await db.query(
      "SELECT 1 FROM invitations WHERE application_id = $1 AND kind = $2 AND status = 'PENDING'",
      [applicationId, kind],
    );
    return rowCount === 1;
  }

  /**
   * Limite anti-spam (O-046) : invitations envoyées par ce recruteur sur 24 heures glissantes (tous statuts,
   * annulées comprises). `retryAfterSeconds` : délai avant qu'une place se libère.
   */
  async dailyUsage(
    db: Queryable,
    recruiterUserId: string,
  ): Promise<{ limit: number | null; used: number; retryAfterSeconds: number }> {
    const { rows } = await db.query<{
      limit: number | null;
      used: number;
      retry_after_seconds: number | null;
    }>(
      `SELECT s.daily_invitation_limit AS limit, count(i.id)::int AS used,
         ceil(extract(epoch FROM (min(i.created_at) + interval '24 hours' - now())))::int AS retry_after_seconds
       FROM recruiter_settings s
         LEFT JOIN invitations i ON i.recruiter_user_id = $1 AND i.created_at > now() - interval '24 hours'
       GROUP BY s.daily_invitation_limit`,
      [recruiterUserId],
    );
    const row = rows[0];
    return {
      limit: row?.limit ?? null,
      used: row?.used ?? 0,
      retryAfterSeconds: Math.max(1, row?.retry_after_seconds ?? 1),
    };
  }

  async insert(
    db: Queryable,
    invitation: {
      kind: InvitationKind;
      companyId: string;
      recruiterUserId: string;
      candidateUserId: string;
      jobOfferId: string;
      applicationId: string | null;
      message: string | null;
      interview: { mode: InterviewMode; at: string; details: string | null } | null;
    },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO invitations (kind, company_id, recruiter_user_id, candidate_user_id, job_offer_id,
         application_id, message, interview_mode, interview_at, interview_details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        invitation.kind,
        invitation.companyId,
        invitation.recruiterUserId,
        invitation.candidateUserId,
        invitation.jobOfferId,
        invitation.applicationId,
        invitation.message,
        invitation.interview?.mode ?? null,
        invitation.interview?.at ?? null,
        invitation.interview?.details ?? null,
      ],
    );
    return rows[0]?.id ?? "";
  }

  // Lecture et actions.

  async lockForCompany(
    db: Queryable,
    companyId: string,
    id: string,
  ): Promise<LockedInvitation | undefined> {
    const { rows } = await db.query<LockedInvitation>(
      "SELECT id, kind, status FROM invitations WHERE id = $1 AND company_id = $2 FOR UPDATE",
      [id, companyId],
    );
    return rows[0];
  }

  /** Invitation pour la visio intégrée, si elle appartient à l'entreprise ou au candidat donné. */
  async liveTarget(
    id: string,
    owner: { companyId: string } | { candidateUserId: string },
  ): Promise<LiveTarget | undefined> {
    const byCompany = "companyId" in owner;
    const { rows } = await this.pool.query<LiveTarget>(
      `SELECT id, kind, status, interview_mode, interview_at FROM invitations
       WHERE id = $1 AND ${byCompany ? "company_id" : "candidate_user_id"} = $2`,
      [id, byCompany ? owner.companyId : owner.candidateUserId],
    );
    return rows[0];
  }

  async lockForCandidate(
    db: Queryable,
    candidateUserId: string,
    id: string,
  ): Promise<LockedInvitation | undefined> {
    const { rows } = await db.query<LockedInvitation>(
      "SELECT id, kind, status FROM invitations WHERE id = $1 AND candidate_user_id = $2 FOR UPDATE",
      [id, candidateUserId],
    );
    return rows[0];
  }

  /** Nouveau statut d'une invitation en attente (et réponse d'une demande d'information). */
  async setStatus(
    db: Queryable,
    id: string,
    status: "ACCEPTED" | "DECLINED" | "CANCELLED",
    answer: string | null = null,
  ): Promise<void> {
    await db.query(
      `UPDATE invitations SET status = $2, answer = $3,
         responded_at = CASE WHEN $2 IN ('ACCEPTED', 'DECLINED') THEN now() END,
         cancelled_at = CASE WHEN $2 = 'CANCELLED' THEN now() END
       WHERE id = $1 AND status = 'PENDING'`,
      [id, status, answer],
    );
  }

  async findForCompany(
    companyId: string,
    id: string,
    db: Queryable = this.pool,
  ): Promise<RecruiterInvitationRow | undefined> {
    const { rows } = await db.query<RecruiterInvitationRow>(
      `${RECRUITER_SELECT()} WHERE i.company_id = $1 AND i.id = $2`,
      [companyId, id],
    );
    return rows[0];
  }

  async listForCompany(
    companyId: string,
    query: RecruiterInvitationsQuery,
  ): Promise<Paged<RecruiterInvitationRow>[]> {
    const params: unknown[] = [companyId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["i.company_id = $1"];
    if (query.kind !== undefined) conditions.push(`i.kind = ${add(query.kind)}`);
    if (query.status !== undefined) conditions.push(`i.status = ${add(query.status)}`);
    if (query.applicationId !== undefined) conditions.push(`ap.id = ${add(query.applicationId)}`);
    if (query.cursor !== undefined)
      conditions.push(after("i.created_at", "i.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<RecruiterInvitationRow>>(
      `${RECRUITER_SELECT(`, ${CURSOR_AT("i.created_at")} AS cursor_at, i.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")}
       ORDER BY i.created_at DESC, i.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  async findForCandidate(
    candidateUserId: string,
    id: string,
  ): Promise<CandidateInvitationRow | undefined> {
    const { rows } = await this.pool.query<CandidateInvitationRow>(
      `${CANDIDATE_SELECT()} WHERE i.candidate_user_id = $1 AND i.id = $2`,
      [candidateUserId, id],
    );
    return rows[0];
  }

  async listForCandidate(
    candidateUserId: string,
    query: CandidateInvitationsQuery,
  ): Promise<Paged<CandidateInvitationRow>[]> {
    const params: unknown[] = [candidateUserId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["i.candidate_user_id = $1"];
    if (query.status !== undefined) conditions.push(`i.status = ${add(query.status)}`);
    if (query.cursor !== undefined)
      conditions.push(after("i.created_at", "i.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<CandidateInvitationRow>>(
      `${CANDIDATE_SELECT(`, ${CURSOR_AT("i.created_at")} AS cursor_at, i.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")}
       ORDER BY i.created_at DESC, i.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }
}
