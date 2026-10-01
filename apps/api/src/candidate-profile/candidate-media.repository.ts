import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";

type Queryable = pg.Pool | pg.PoolClient;

export type MediaPurpose = "PROFILE_PHOTO" | "CV_PDF";

export interface MediaRow {
  user_id: string;
  purpose: MediaPurpose;
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  original_filename: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface MediaMetadata {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  originalFilename: string | null;
  sha256: string;
}

const COLUMNS = `user_id, purpose, storage_key, mime_type, size_bytes, width, height, original_filename,
  created_at, updated_at`;

/** Délai après lequel un envoi non confirmé est considéré comme abandonné (objet à supprimer). */
const PENDING_UPLOAD_GRACE = "15 minutes";

/**
 * Accès SQL aux fichiers du candidat (photo, CV) et à la file des objets de stockage à supprimer. Lectures et
 * modifications toujours filtrées par le propriétaire (`user_id` issu de la session).
 */
@Injectable()
export class CandidateMediaRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async find(ownerUserId: string, purpose: MediaPurpose): Promise<MediaRow | undefined> {
    const { rows } = await this.pool.query<MediaRow>(
      `SELECT ${COLUMNS} FROM candidate_media WHERE user_id = $1 AND purpose = $2`,
      [ownerUserId, purpose],
    );
    return rows[0];
  }

  async profileExists(ownerUserId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "SELECT 1 FROM candidate_profiles WHERE user_id = $1",
      [ownerUserId],
    );
    return rowCount === 1;
  }

  /** Envoi en cours : clé enregistrée AVANT l'écriture de l'objet (aucun objet sans trace en base). */
  async markUploadPending(storageKey: string): Promise<void> {
    await this.pool.query(
      "INSERT INTO media_storage_deletions (storage_key, reason) VALUES ($1, 'UPLOAD_PENDING')",
      [storageKey],
    );
  }

  /**
   * Nouvelle référence active (création ou remplacement). En cas de remplacement, l'ancienne clé est mise en
   * file de suppression par le déclencheur `candidate_media_released_key`, dans la même transaction.
   */
  async upsert(
    db: Queryable,
    ownerUserId: string,
    purpose: MediaPurpose,
    media: MediaMetadata,
  ): Promise<MediaRow | undefined> {
    const { rows } = await db.query<MediaRow>(
      `INSERT INTO candidate_media
         (user_id, purpose, storage_key, mime_type, size_bytes, width, height, original_filename, sha256)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id, purpose) DO UPDATE SET
         storage_key = EXCLUDED.storage_key, mime_type = EXCLUDED.mime_type,
         size_bytes = EXCLUDED.size_bytes, width = EXCLUDED.width, height = EXCLUDED.height,
         original_filename = EXCLUDED.original_filename, sha256 = EXCLUDED.sha256
       RETURNING ${COLUMNS}`,
      [
        ownerUserId,
        purpose,
        media.storageKey,
        media.mimeType,
        media.sizeBytes,
        media.width,
        media.height,
        media.originalFilename,
        media.sha256,
      ],
    );
    return rows[0];
  }

  /** L'envoi est confirmé : la nouvelle clé n'est plus « en attente ». */
  async confirmUpload(db: Queryable, storageKey: string): Promise<void> {
    await db.query(
      "DELETE FROM media_storage_deletions WHERE storage_key = $1 AND reason = 'UPLOAD_PENDING'",
      [storageKey],
    );
  }

  /** Supprime la référence active (la clé est mise en file par le déclencheur) ; `undefined` si absente. */
  async remove(
    db: Queryable,
    ownerUserId: string,
    purpose: MediaPurpose,
  ): Promise<Pick<MediaRow, "user_id" | "storage_key"> | undefined> {
    const { rows } = await db.query<Pick<MediaRow, "user_id" | "storage_key">>(
      `DELETE FROM candidate_media WHERE user_id = $1 AND purpose = $2 RETURNING user_id, storage_key`,
      [ownerUserId, purpose],
    );
    return rows[0];
  }

  /**
   * Clés à supprimer du stockage : libérées (remplacées, supprimées, cascade) ou envois abandonnés, jamais
   * une clé encore référencée (photo, CV, vidéo ou miniature : vue `media_storage_references`, Lot 3.E).
   */
  async releasedKeys(limit: number): Promise<string[]> {
    const { rows } = await this.pool.query<{ storage_key: string }>(
      `SELECT d.storage_key FROM media_storage_deletions d
       WHERE (d.reason <> 'UPLOAD_PENDING' OR d.created_at < now() - interval '${PENDING_UPLOAD_GRACE}')
         AND NOT EXISTS (SELECT 1 FROM media_storage_references r WHERE r.storage_key = d.storage_key)
       ORDER BY d.created_at LIMIT $1`,
      [limit],
    );
    return rows.map((row) => row.storage_key);
  }

  /**
   * Clé encore référencée (photo, CV, vidéo, miniature, ou fichier figé d'une candidature — Lot 3.F) : son objet
   * ne doit jamais être supprimé du stockage.
   */
  async isReferenced(storageKey: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "SELECT 1 FROM media_storage_references WHERE storage_key = $1 LIMIT 1",
      [storageKey],
    );
    return rowCount === 1;
  }

  /** Objet supprimé du stockage : la clé sort de la file (sauf si elle est de nouveau référencée). */
  async forget(storageKey: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM media_storage_deletions d WHERE d.storage_key = $1
         AND NOT EXISTS (SELECT 1 FROM media_storage_references r WHERE r.storage_key = d.storage_key)`,
      [storageKey],
    );
  }

  async recordFailedAttempt(storageKey: string): Promise<void> {
    await this.pool.query(
      "UPDATE media_storage_deletions SET attempts = attempts + 1 WHERE storage_key = $1",
      [storageKey],
    );
  }
}
