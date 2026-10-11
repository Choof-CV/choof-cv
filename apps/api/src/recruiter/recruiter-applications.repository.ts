import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { after } from "../candidate-jobs/candidate-jobs.repository.js";
import type { ApplicationStatus } from "../candidate-jobs/candidate-jobs.schemas.js";
import { CURSOR_AT } from "../candidate-jobs/pagination.js";
import type { VideoCvSubtitles } from "../candidate-profile/candidate-video.schemas.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { Queryable } from "./company.repository.js";
import type {
  ReceivedApplicationsQuery,
  RecruiterStatus,
} from "./recruiter-applications.schemas.js";

type Reference = { id: string; code: string; labelFr: string; labelAr: string };

export interface ReceivedApplicationRow {
  id: string;
  /** Compte du candidat : usage interne uniquement (profil, photo), jamais renvoyé. */
  candidate_user_id: string;
  status: ApplicationStatus;
  job_id: string;
  job_title: string;
  first_name: string;
  last_name: string;
  headline: string | null;
  city: (Reference & { regionId: string }) | null;
  video_title: string;
  video_duration_ms: number;
  video_width: number;
  video_height: number;
  video_mime: string;
  video_key: string;
  video_size_bytes: string;
  thumbnail_key: string;
  thumbnail_mime: string;
  has_stream: boolean;
  subtitles: VideoCvSubtitles | null;
  cv_key: string | null;
  cv_filename: string | null;
  cv_size_bytes: number | null;
  status_changed_at: Date;
  created_at: Date;
}

/**
 * Candidatures reçues : toujours jointes à une offre DE L'ENTREPRISE du recruteur (`j.company_id`). Une candidature
 * à l'offre d'une autre entreprise n'est jamais lue.
 */
const select = (
  extra = "",
) => `SELECT a.id, a.user_id AS candidate_user_id, a.status, j.id AS job_id,
    j.title AS job_title, p.first_name, p.last_name, p.headline,
    CASE WHEN ci.id IS NULL THEN NULL ELSE json_build_object('id', ci.id, 'code', ci.code, 'labelFr', ci.label_fr,
      'labelAr', ci.label_ar, 'regionId', ci.region_id) END AS city,
    a.video_title, a.video_duration_ms, a.video_width, a.video_height, a.video_mime, a.video_key,
    a.video_size_bytes, a.thumbnail_key, a.thumbnail_mime, (a.stream_key IS NOT NULL) AS has_stream, a.subtitles, a.cv_key, a.cv_filename, a.cv_size_bytes,
    a.status_changed_at, a.created_at${extra}
  FROM applications a
    JOIN job_offers j ON j.id = a.job_offer_id
    JOIN candidate_profiles p ON p.user_id = a.user_id
    LEFT JOIN cities ci ON ci.id = p.city_id`;

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

@Injectable()
export class RecruiterApplicationsRepository {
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

  /** Candidatures d'une offre de l'entreprise, les plus récentes d'abord ; filtre de statut facultatif. */
  async listForJob(
    companyId: string,
    jobId: string,
    query: ReceivedApplicationsQuery,
  ): Promise<Paged<ReceivedApplicationRow>[]> {
    const params: unknown[] = [companyId, jobId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["j.company_id = $1", "a.job_offer_id = $2"];
    if (query.status !== undefined) conditions.push(`a.status = ${add(query.status)}`);
    if (query.cursor !== undefined)
      conditions.push(after("a.created_at", "a.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<ReceivedApplicationRow>>(
      `${select(`, ${CURSOR_AT("a.created_at")} AS cursor_at, a.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")}
       ORDER BY a.created_at DESC, a.id DESC LIMIT $3`,
      params,
    );
    return rows;
  }

  /** Toutes les candidatures non retirées d'une offre de l'entreprise (export, §7.4), plus anciennes d'abord. */
  async exportForJob(companyId: string, jobId: string): Promise<ReceivedApplicationRow[]> {
    const { rows } = await this.pool.query<ReceivedApplicationRow>(
      `${select()} WHERE j.company_id = $1 AND a.job_offer_id = $2 AND a.status <> 'WITHDRAWN'
       ORDER BY a.created_at, a.id LIMIT 5000`,
      [companyId, jobId],
    );
    return rows;
  }

  async find(
    companyId: string,
    applicationId: string,
    db: Queryable = this.pool,
  ): Promise<ReceivedApplicationRow | undefined> {
    const { rows } = await db.query<ReceivedApplicationRow>(
      `${select()} WHERE j.company_id = $1 AND a.id = $2`,
      [companyId, applicationId],
    );
    return rows[0];
  }

  /** Verrouille la candidature (offre de l'entreprise uniquement) ; statut actuel. */
  async lock(
    db: Queryable,
    companyId: string,
    applicationId: string,
  ): Promise<{ status: ApplicationStatus } | undefined> {
    const { rows } = await db.query<{ status: ApplicationStatus }>(
      `SELECT a.status FROM applications a JOIN job_offers j ON j.id = a.job_offer_id
       WHERE a.id = $1 AND j.company_id = $2 FOR UPDATE OF a`,
      [applicationId, companyId],
    );
    return rows[0];
  }

  /** Nouveau statut ; l'auteur est inscrit dans l'historique (déclencheur, `choofcv.actor`). */
  async setStatus(
    db: Queryable,
    applicationId: string,
    status: RecruiterStatus,
    actorUserId: string,
  ): Promise<void> {
    await db.query("SELECT set_config('choofcv.actor', $1, true)", [actorUserId]);
    await db.query("UPDATE applications SET status = $2 WHERE id = $1 AND status <> 'WITHDRAWN'", [
      applicationId,
      status,
    ]);
  }

  /** Historique ; auteur : le candidat, un membre de l'entreprise, ou inconnu (NULL). */
  async history(
    companyId: string,
    applicationId: string,
  ): Promise<
    {
      from_status: ApplicationStatus | null;
      to_status: ApplicationStatus;
      changed_at: Date;
      by: "CANDIDATE" | "COMPANY" | null;
    }[]
  > {
    const { rows } = await this.pool.query<{
      from_status: ApplicationStatus | null;
      to_status: ApplicationStatus;
      changed_at: Date;
      by: "CANDIDATE" | "COMPANY" | null;
    }>(
      `SELECT h.from_status, h.to_status, h.changed_at,
         CASE WHEN h.changed_by = a.user_id THEN 'CANDIDATE'
              WHEN EXISTS (SELECT 1 FROM company_members m WHERE m.user_id = h.changed_by AND m.company_id = $1)
                THEN 'COMPANY' END AS by
       FROM application_status_history h
         JOIN applications a ON a.id = h.application_id
         JOIN job_offers j ON j.id = a.job_offer_id
       WHERE j.company_id = $1 AND a.id = $2
       ORDER BY h.id`,
      [companyId, applicationId],
    );
    return rows;
  }

  async notes(
    companyId: string,
    applicationId: string,
  ): Promise<
    {
      id: string;
      body: string;
      author_user_id: string | null;
      first_name: string | null;
      last_name: string | null;
      created_at: Date;
    }[]
  > {
    const { rows } = await this.pool.query<{
      id: string;
      body: string;
      author_user_id: string | null;
      first_name: string | null;
      last_name: string | null;
      created_at: Date;
    }>(
      `SELECT n.id, n.body, n.author_user_id, m.first_name, m.last_name, n.created_at
       FROM application_notes n
         JOIN applications a ON a.id = n.application_id
         JOIN job_offers j ON j.id = a.job_offer_id
         LEFT JOIN company_members m ON m.user_id = n.author_user_id AND m.company_id = j.company_id
       WHERE j.company_id = $1 AND a.id = $2
       ORDER BY n.created_at, n.id`,
      [companyId, applicationId],
    );
    return rows;
  }

  async addNote(
    db: Queryable,
    applicationId: string,
    authorUserId: string,
    body: string,
  ): Promise<void> {
    await db.query(
      "INSERT INTO application_notes (application_id, author_user_id, body) VALUES ($1, $2, $3)",
      [applicationId, authorUserId, body],
    );
  }

  /** L'offre appartient-elle à l'entreprise ? (liste et export des candidatures d'une offre). */
  async ownsJob(companyId: string, jobId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "SELECT 1 FROM job_offers WHERE id = $1 AND company_id = $2",
      [jobId, companyId],
    );
    return rowCount === 1;
  }
}
