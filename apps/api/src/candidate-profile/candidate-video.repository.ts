import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { StreamRendition } from "../media/video-stream.js";
import type { VideoCvStatus, VideoCvSubtitles } from "./candidate-video.schemas.js";

type Queryable = pg.Pool | pg.PoolClient;
type Reference = { id: string; code: string; labelFr: string; labelAr: string };

export interface VideoCvRow {
  id: string;
  user_id: string;
  status: VideoCvStatus;
  title: string | null;
  occupation: Reference | null;
  skills: Reference[];
  video_key: string;
  video_mime: string;
  video_size_bytes: string;
  duration_ms: number;
  width: number;
  height: number;
  thumbnail_key: string;
  thumbnail_mime: string;
  thumbnail_width: number;
  thumbnail_height: number;
  has_stream: boolean;
  subtitles: VideoCvSubtitles | null;
  refusal_reason: "PROCESSING_FAILED" | "MODERATION" | null;
  moderation_reason: string | null;
  public_listing: boolean;
  public_listing_consented_at: Date | null;
  public_listing_text_version: string | null;
  public_listing_blocked_reason: string | null;
  processing_attempts: number;
  processed_at: Date | null;
  published_at: Date | null;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/** Fichiers d'un CV vidéo, validés et déjà écrits dans le stockage. */
export interface VideoCvMedia {
  videoKey: string;
  videoMime: string;
  videoSizeBytes: number;
  videoSha256: string;
  durationMs: number;
  width: number;
  height: number;
  thumbnailKey: string;
  thumbnailMime: string;
  thumbnailSizeBytes: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
  /** Streaming adaptatif (HLS), produit par le traitement ; absent pour une vidéo envoyée. */
  stream?: VideoCvStream;
}

export interface VideoCvStream {
  key: string;
  sizeBytes: number;
  sha256: string;
  renditions: StreamRendition[];
}

const reference = (alias: string) =>
  `json_build_object('id', ${alias}.id, 'code', ${alias}.code, 'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar)`;

const SELECT = `SELECT v.id, v.user_id, v.status, v.title,
    CASE WHEN o.id IS NULL THEN NULL ELSE ${reference("o")} END AS occupation,
    COALESCE((SELECT json_agg(${reference("s")} ORDER BY s.label_fr, s.code)
              FROM video_cv_skills vs JOIN skills s ON s.id = vs.skill_id
              WHERE vs.video_cv_id = v.id), '[]'::json) AS skills,
    v.video_key, v.video_mime, v.video_size_bytes, v.duration_ms, v.width, v.height,
    v.thumbnail_key, v.thumbnail_mime, v.thumbnail_width, v.thumbnail_height,
    (v.stream_key IS NOT NULL) AS has_stream, v.subtitles,
    v.refusal_reason, v.moderation_reason, v.public_listing, v.public_listing_consented_at,
    v.public_listing_text_version, v.public_listing_blocked_reason, v.processing_attempts, v.processed_at, v.published_at,
    v.archived_at,
    v.created_at, v.updated_at
  FROM video_cvs v LEFT JOIN occupations o ON o.id = v.occupation_id`;

/**
 * Accès SQL aux CV vidéo. Toute action du candidat est filtrée par le propriétaire (`user_id` issu de la
 * session). Seul le traitement en arrière-plan (action du système) désigne une vidéo par son identifiant.
 */
@Injectable()
export class CandidateVideoRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async settings(): Promise<{ minDurationSeconds: number; maxDurationSeconds: number }> {
    const { rows } = await this.pool.query<{ min: number; max: number }>(
      "SELECT min_duration_seconds AS min, max_duration_seconds AS max FROM video_cv_settings WHERE id",
    );
    const row = rows[0];
    if (row === undefined) throw new Error("paramètres du CV vidéo absents (video_cv_settings)");
    return { minDurationSeconds: row.min, maxDurationSeconds: row.max };
  }

  async list(ownerUserId: string): Promise<VideoCvRow[]> {
    const { rows } = await this.pool.query<VideoCvRow>(
      `${SELECT} WHERE v.user_id = $1 ORDER BY v.created_at DESC, v.id`,
      [ownerUserId],
    );
    return rows;
  }

  async find(
    ownerUserId: string,
    id: string,
    db: Queryable = this.pool,
  ): Promise<VideoCvRow | undefined> {
    const { rows } = await db.query<VideoCvRow>(`${SELECT} WHERE v.id = $1 AND v.user_id = $2`, [
      id,
      ownerUserId,
    ]);
    return rows[0];
  }

  /** Verrouille la vidéo du propriétaire pour la transaction ; statut et clés actuels. */
  async lock(
    db: Queryable,
    ownerUserId: string,
    id: string,
  ): Promise<
    | (Pick<
        VideoCvRow,
        | "user_id"
        | "status"
        | "title"
        | "width"
        | "height"
        | "duration_ms"
        | "public_listing_blocked_reason"
      > & {
        occupation_id: string | null;
      })
    | undefined
  > {
    const { rows } = await db.query<
      Pick<
        VideoCvRow,
        | "user_id"
        | "status"
        | "title"
        | "width"
        | "height"
        | "duration_ms"
        | "public_listing_blocked_reason"
      > & {
        occupation_id: string | null;
      }
    >(
      `SELECT user_id, status, title, occupation_id, width, height, duration_ms, public_listing_blocked_reason
       FROM video_cvs WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [id, ownerUserId],
    );
    return rows[0];
  }

  async insert(db: Queryable, ownerUserId: string, media: VideoCvMedia): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO video_cvs (user_id, video_key, video_mime, video_size_bytes, video_sha256, duration_ms,
         width, height, thumbnail_key, thumbnail_mime, thumbnail_size_bytes, thumbnail_width, thumbnail_height)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [ownerUserId, ...mediaValues(media)],
    );
    return rows[0]?.id ?? "";
  }

  /**
   * Nouveaux fichiers pour une vidéo existante : retour en traitement, publication retirée. Les anciennes
   * clés sont mises en file de suppression par le déclencheur, dans la même transaction.
   */
  async replaceMedia(
    db: Queryable,
    ownerUserId: string,
    id: string,
    media: VideoCvMedia,
  ): Promise<void> {
    await db.query(
      `UPDATE video_cvs SET video_key = $3, video_mime = $4, video_size_bytes = $5, video_sha256 = $6,
         duration_ms = $7, width = $8, height = $9, thumbnail_key = $10, thumbnail_mime = $11,
         thumbnail_size_bytes = $12, thumbnail_width = $13, thumbnail_height = $14,
         stream_key = $15, stream_size_bytes = $16, stream_sha256 = $17, stream_renditions = $18,
         subtitles = NULL, public_listing = false,
         status = 'PROCESSING', refusal_reason = NULL, processing_attempts = 0,
         processed_at = NULL, published_at = NULL
       WHERE id = $1 AND user_id = $2`,
      [
        id,
        ownerUserId,
        ...mediaValues(media),
        media.stream?.key ?? null,
        media.stream?.sizeBytes ?? null,
        media.stream?.sha256 ?? null,
        media.stream === undefined ? null : JSON.stringify(media.stream.renditions),
      ],
    );
  }

  /** Sous-titres (§6.3) : remplacés en bloc ; `null` les supprime. */
  async updateSubtitles(
    db: Queryable,
    ownerUserId: string,
    id: string,
    subtitles: VideoCvSubtitles | null,
  ): Promise<void> {
    await db.query("UPDATE video_cvs SET subtitles = $3 WHERE id = $1 AND user_id = $2", [
      id,
      ownerUserId,
      subtitles === null ? null : JSON.stringify(subtitles),
    ]);
  }

  /**
   * Partage dans le fil public (opt-in) : activation datée et rattachée à la version du texte affiché ; la
   * désactivation conserve la date du dernier consentement (traçabilité). Jamais activé si la modération l'a retiré.
   */
  async setPublicListing(
    db: Queryable,
    ownerUserId: string,
    id: string,
    consent: { textVersion: string } | null,
  ): Promise<void> {
    if (consent === null) {
      await db.query("UPDATE video_cvs SET public_listing = false WHERE id = $1 AND user_id = $2", [
        id,
        ownerUserId,
      ]);
      return;
    }
    await db.query(
      `UPDATE video_cvs SET public_listing = true, public_listing_consented_at = now(),
         public_listing_text_version = $3 WHERE id = $1 AND user_id = $2`,
      [id, ownerUserId, consent.textVersion],
    );
  }

  async updateMetadata(
    db: Queryable,
    ownerUserId: string,
    id: string,
    title: string | null,
    occupationId: string | null,
    skillIds: string[],
  ): Promise<void> {
    await db.query(
      "UPDATE video_cvs SET title = $3, occupation_id = $4 WHERE id = $1 AND user_id = $2",
      [id, ownerUserId, title, occupationId],
    );
    await db.query(
      "DELETE FROM video_cv_skills WHERE video_cv_id = $1 AND skill_id <> ALL($2::uuid[])",
      [id, skillIds],
    );
    await db.query(
      `INSERT INTO video_cv_skills (video_cv_id, skill_id)
       SELECT $1, skill_id FROM unnest($2::uuid[]) AS skill_id ON CONFLICT DO NOTHING`,
      [id, skillIds],
    );
  }

  async skillCount(db: Queryable, id: string): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM video_cv_skills WHERE video_cv_id = $1",
      [id],
    );
    return rows[0]?.n ?? 0;
  }

  async setStatus(
    db: Queryable,
    ownerUserId: string,
    id: string,
    status: "PUBLISHED" | "ARCHIVED",
  ): Promise<void> {
    await db.query(
      status === "PUBLISHED"
        ? "UPDATE video_cvs SET status = 'PUBLISHED', published_at = now() WHERE id = $1 AND user_id = $2"
        : `UPDATE video_cvs SET status = 'ARCHIVED', archived_at = now(), published_at = NULL
           WHERE id = $1 AND user_id = $2`,
      [id, ownerUserId],
    );
  }

  async remove(
    db: Queryable,
    ownerUserId: string,
    id: string,
  ): Promise<{ user_id: string; video_key: string; thumbnail_key: string } | undefined> {
    const { rows } = await db.query<{ user_id: string; video_key: string; thumbnail_key: string }>(
      "DELETE FROM video_cvs WHERE id = $1 AND user_id = $2 RETURNING user_id, video_key, thumbnail_key",
      [id, ownerUserId],
    );
    return rows[0];
  }

  /** Catégorie métier sélectionnable : active, et famille active pour un métier. */
  async isSelectableOccupation(db: Queryable, id: string): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM occupations o LEFT JOIN occupations p ON p.id = o.parent_id
       WHERE o.id = $1 AND o.is_active AND (o.parent_id IS NULL OR p.is_active)`,
      [id],
    );
    return rowCount === 1;
  }

  /** Compétences non sélectionnables (inconnues, inactives, non APPROVED) parmi celles demandées. */
  async unselectableSkills(db: Queryable, ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const { rows } = await db.query<{ id: string }>(
      `SELECT requested.id FROM unnest($1::uuid[]) AS requested(id)
       WHERE NOT EXISTS (SELECT 1 FROM skills s WHERE s.id = requested.id AND s.is_active AND s.status = 'APPROVED')`,
      [ids],
    );
    return rows.map((row) => row.id);
  }

  // Traitement en arrière-plan (action du système).

  async forProcessing(
    id: string,
  ): Promise<
    { id: string; user_id: string; video_key: string; processing_attempts: number } | undefined
  > {
    const { rows } = await this.pool.query<{
      id: string;
      user_id: string;
      video_key: string;
      processing_attempts: number;
    }>(
      "SELECT id, user_id, video_key, processing_attempts FROM video_cvs WHERE id = $1 AND status = 'PROCESSING'",
      [id],
    );
    return rows[0];
  }

  async replaceProcessed(
    db: Queryable,
    userId: string,
    id: string,
    originalKey: string,
    media: VideoCvMedia,
  ): Promise<boolean> {
    const locked = await db.query(
      "SELECT id FROM video_cvs WHERE id=$1 AND user_id=$2 AND video_key=$3 AND status='PROCESSING' FOR UPDATE",
      [id, userId, originalKey],
    );
    if (locked.rowCount !== 1) return false;
    await this.replaceMedia(db, userId, id, media);
    await db.query(
      "UPDATE video_cvs SET status='DRAFT',processed_at=now(),processing_attempts=processing_attempts+1 WHERE id=$1",
      [id],
    );
    return true;
  }

  /** Traitement réussi : brouillon, uniquement si la vidéo traitée est toujours celle de la ligne. */
  async markProcessed(
    id: string,
    videoKey: string,
    processed: { durationMs: number; width: number; height: number },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE video_cvs SET status = 'DRAFT', processed_at = now(),
         duration_ms = $3, width = $4, height = $5, processing_attempts = processing_attempts + 1
       WHERE id = $1 AND video_key = $2 AND status = 'PROCESSING'`,
      [id, videoKey, processed.durationMs, processed.width, processed.height],
    );
  }

  async markRefused(id: string, videoKey: string): Promise<void> {
    await this.pool.query(
      `UPDATE video_cvs SET status = 'REFUSED', refusal_reason = 'PROCESSING_FAILED',
         processing_attempts = processing_attempts + 1
       WHERE id = $1 AND video_key = $2 AND status = 'PROCESSING'`,
      [id, videoKey],
    );
  }

  async recordAttempt(id: string, videoKey: string): Promise<void> {
    await this.pool.query(
      `UPDATE video_cvs SET processing_attempts = processing_attempts + 1
       WHERE id = $1 AND video_key = $2 AND status = 'PROCESSING'`,
      [id, videoKey],
    );
  }

  /** Vidéos en traitement depuis au moins `graceSeconds` (reprise après redémarrage ou échec transitoire). */
  async pendingProcessing(limit: number, graceSeconds: number): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM video_cvs WHERE status = 'PROCESSING'
         AND updated_at <= now() - make_interval(secs => $2)
       ORDER BY updated_at LIMIT $1`,
      [limit, graceSeconds],
    );
    return rows.map((row) => row.id);
  }
}

function mediaValues(media: VideoCvMedia): unknown[] {
  return [
    media.videoKey,
    media.videoMime,
    media.videoSizeBytes,
    media.videoSha256,
    media.durationMs,
    media.width,
    media.height,
    media.thumbnailKey,
    media.thumbnailMime,
    media.thumbnailSizeBytes,
    media.thumbnailWidth,
    media.thumbnailHeight,
  ];
}
