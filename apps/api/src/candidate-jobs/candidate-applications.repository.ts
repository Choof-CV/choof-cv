import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import {
  after,
  JOB_JOINS,
  JOB_SUMMARY_COLUMNS,
  type JobSummaryRow,
  type Queryable,
} from "./candidate-jobs.repository.js";
import type { ApplicationStatus } from "./candidate-jobs.schemas.js";
import { CURSOR_AT, type Cursor } from "./pagination.js";

export interface ApplicationRow {
  id: string;
  user_id: string;
  status: ApplicationStatus;
  job: JobSummaryRow;
  video_cv_id: string | null;
  video_title: string;
  video_duration_ms: number;
  cv_filename: string | null;
  cv_size_bytes: number | null;
  status_changed_at: Date;
  withdrawn_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/** CV vidéo du candidat, verrouillé pour la durée de la candidature (ni remplacé ni supprimé entre-temps). */
export interface LockedVideoCv {
  status: string;
  title: string | null;
  video_key: string;
  video_mime: string;
  video_size_bytes: string;
  video_sha256: string;
  duration_ms: number;
  width: number;
  height: number;
  thumbnail_key: string;
  thumbnail_mime: string;
}

export interface LockedCv {
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  original_filename: string | null;
}

/** Résumé de l'offre d'une candidature : la sous-requête reprend les colonnes du fil (candidat `$1`). */
const select = (extra = "") => `SELECT a.id, a.user_id, a.status,
    (SELECT row_to_json(summary) FROM (SELECT ${JOB_SUMMARY_COLUMNS} FROM job_offers j ${JOB_JOINS}
      WHERE j.id = a.job_offer_id) AS summary) AS job,
    a.video_cv_id, a.video_title, a.video_duration_ms, a.cv_filename, a.cv_size_bytes,
    a.status_changed_at, a.withdrawn_at, a.created_at, a.updated_at${extra}
  FROM applications a`;

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/**
 * Candidatures du candidat. Toute requête est filtrée par le propriétaire (`user_id` issu de la session) ;
 * les médias sont lus uniquement parmi ceux du candidat connecté.
 */
@Injectable()
export class CandidateApplicationsRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async find(
    ownerUserId: string,
    id: string,
    db: Queryable = this.pool,
  ): Promise<ApplicationRow | undefined> {
    const { rows } = await db.query<ApplicationRow>(
      `${select()} WHERE a.user_id = $1 AND a.id = $2`,
      [ownerUserId, id],
    );
    return rows[0];
  }

  async list(
    ownerUserId: string,
    page: { cursor?: Cursor; limit: number },
  ): Promise<Paged<ApplicationRow>[]> {
    const params: unknown[] = [ownerUserId, page.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["a.user_id = $1"];
    if (page.cursor !== undefined) conditions.push(after("a.created_at", "a.id", page.cursor, add));
    const { rows } = await this.pool.query<Paged<ApplicationRow>>(
      `${select(`, ${CURSOR_AT("a.created_at")} AS cursor_at, a.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")}
       ORDER BY a.created_at DESC, a.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  async history(
    ownerUserId: string,
    id: string,
  ): Promise<
    { from_status: ApplicationStatus | null; to_status: ApplicationStatus; changed_at: Date }[]
  > {
    const { rows } = await this.pool.query<{
      from_status: ApplicationStatus | null;
      to_status: ApplicationStatus;
      changed_at: Date;
    }>(
      `SELECT h.from_status, h.to_status, h.changed_at FROM application_status_history h
       JOIN applications a ON a.id = h.application_id
       WHERE a.user_id = $1 AND a.id = $2 ORDER BY h.id`,
      [ownerUserId, id],
    );
    return rows;
  }

  /** Candidature existante du candidat pour cette offre (quel que soit son statut). */
  async existing(
    db: Queryable,
    ownerUserId: string,
    jobId: string,
  ): Promise<{ status: ApplicationStatus } | undefined> {
    const { rows } = await db.query<{ status: ApplicationStatus }>(
      "SELECT status FROM applications WHERE user_id = $1 AND job_offer_id = $2",
      [ownerUserId, jobId],
    );
    return rows[0];
  }

  /** CV vidéo du candidat connecté UNIQUEMENT (`undefined` pour un identifiant inconnu ou d'un autre candidat). */
  async lockVideoCv(
    db: Queryable,
    ownerUserId: string,
    videoCvId: string,
  ): Promise<LockedVideoCv | undefined> {
    const { rows } = await db.query<LockedVideoCv>(
      `SELECT status, title, video_key, video_mime, video_size_bytes, video_sha256, duration_ms, width, height,
         thumbnail_key, thumbnail_mime
       FROM video_cvs WHERE id = $1 AND user_id = $2 FOR SHARE`,
      [videoCvId, ownerUserId],
    );
    return rows[0];
  }

  /** CV PDF actuel du candidat connecté UNIQUEMENT. */
  async lockCv(db: Queryable, ownerUserId: string): Promise<LockedCv | undefined> {
    const { rows } = await db.query<LockedCv>(
      `SELECT storage_key, mime_type, size_bytes, sha256, original_filename FROM candidate_media
       WHERE user_id = $1 AND purpose = 'CV_PDF' FOR SHARE`,
      [ownerUserId],
    );
    return rows[0];
  }

  /**
   * Invitation à postuler (Lot 3.I) du candidat connecté pour cette offre, en attente ou acceptée : postuler vaut
   * acceptation. Renvoie son identifiant (référencé par la candidature), ou `null`.
   */
  async claimApplyInvitation(
    db: Queryable,
    ownerUserId: string,
    jobId: string,
  ): Promise<string | null> {
    const { rows } = await db.query<{ id: string }>(
      `UPDATE invitations SET status = 'ACCEPTED', responded_at = COALESCE(responded_at, now())
       WHERE candidate_user_id = $1 AND job_offer_id = $2 AND kind = 'APPLY'
         AND status IN ('PENDING', 'ACCEPTED')
       RETURNING id`,
      [ownerUserId, jobId],
    );
    return rows[0]?.id ?? null;
  }

  /** Nouvelle candidature, médias figés (copie des clés et empreintes des fichiers envoyés). */
  async insert(
    db: Queryable,
    ownerUserId: string,
    jobId: string,
    videoCvId: string,
    video: LockedVideoCv & { title: string },
    cv: LockedCv | null,
    invitationId: string | null = null,
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO applications (user_id, job_offer_id, video_cv_id, video_title, video_key, video_mime,
         video_size_bytes, video_sha256, video_duration_ms, video_width, video_height, thumbnail_key,
         thumbnail_mime, cv_key, cv_mime, cv_size_bytes, cv_sha256, cv_filename, invitation_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
       RETURNING id`,
      [
        ownerUserId,
        jobId,
        videoCvId,
        video.title,
        video.video_key,
        video.video_mime,
        video.video_size_bytes,
        video.video_sha256,
        video.duration_ms,
        video.width,
        video.height,
        video.thumbnail_key,
        video.thumbnail_mime,
        cv?.storage_key ?? null,
        cv?.mime_type ?? null,
        cv?.size_bytes ?? null,
        cv?.sha256 ?? null,
        cv === null ? null : (cv.original_filename ?? "cv.pdf"),
        invitationId,
      ],
    );
    const id = rows[0]?.id ?? "";
    // Streaming adaptatif figé avec la vidéo (même objet), seulement s'il correspond à la vidéo copiée.
    await db.query(
      `UPDATE applications a SET stream_key = v.stream_key, stream_size_bytes = v.stream_size_bytes,
         stream_renditions = v.stream_renditions
       FROM video_cvs v
       WHERE a.id = $1 AND v.id = a.video_cv_id AND v.video_key = a.video_key AND v.stream_key IS NOT NULL`,
      [id],
    );
    // Sous-titres figés avec la vidéo (même horodatage).
    await db.query(
      `UPDATE applications a SET subtitles = v.subtitles FROM video_cvs v
       WHERE a.id = $1 AND v.id = a.video_cv_id AND v.video_key = a.video_key AND v.subtitles IS NOT NULL`,
      [id],
    );
    return id;
  }

  async lock(
    db: Queryable,
    ownerUserId: string,
    id: string,
  ): Promise<{ user_id: string; status: ApplicationStatus } | undefined> {
    const { rows } = await db.query<{ user_id: string; status: ApplicationStatus }>(
      "SELECT user_id, status FROM applications WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [id, ownerUserId],
    );
    return rows[0];
  }

  async withdraw(db: Queryable, ownerUserId: string, id: string): Promise<void> {
    await db.query(
      `UPDATE applications SET status = 'WITHDRAWN', withdrawn_at = now()
       WHERE id = $1 AND user_id = $2 AND status <> 'WITHDRAWN'`,
      [id, ownerUserId],
    );
  }
}
