import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import type { CandidateIdentity } from "../auth/candidate-ownership.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { CandidateMediaRepository } from "./candidate-media.repository.js";
import { CandidateMediaService, type UploadedMedia } from "./candidate-media.service.js";

/** Taille conseillée d'un morceau (1 Mio) et taille maximale acceptée (2 Mio). */
export const UPLOAD_CHUNK_BYTES = 1024 * 1024;
export const UPLOAD_CHUNK_MAX_BYTES = 2 * 1024 * 1024;

export interface VideoUploadView {
  id: string;
  sizeBytes: number;
  receivedBytes: number;
  chunkSizeBytes: number;
  expiresAt: string;
}

interface UploadRow {
  id: string;
  user_id: string;
  size_bytes: string;
  mime_type: string;
  received_bytes: string;
  expires_at: Date;
}

const view = (row: UploadRow): VideoUploadView => ({
  id: row.id,
  sizeBytes: Number(row.size_bytes),
  receivedBytes: Number(row.received_bytes),
  chunkSizeBytes: UPLOAD_CHUNK_BYTES,
  expiresAt: row.expires_at.toISOString(),
});
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const storageUnavailable = () =>
  new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
    errors: [{ path: "", code: "storage_unavailable" }],
  });

/**
 * Reprise d'un téléversement interrompu (CDC §12.2). La vidéo arrive par morceaux, dans l'ordre ; chaque
 * morceau est écrit dans le stockage privé avant d'être compté. Après une coupure, l'application relit
 * `receivedBytes` et reprend à cet endroit ; un morceau déjà reçu (réponse perdue) est refusé avec la position
 * attendue, sans doublon. Une seule session par candidat (une nouvelle remplace l'ancienne), valable 24 h ;
 * terminée, abandonnée ou expirée, ses morceaux sont supprimés du stockage.
 */
@Injectable()
export class VideoUploadsService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(CandidateMediaRepository) private readonly mediaRepository: CandidateMediaRepository,
    @Inject(CandidateMediaService) private readonly media: CandidateMediaService,
  ) {}

  async start(
    candidate: CandidateIdentity,
    input: { sizeBytes: number; mimeType: string },
  ): Promise<VideoUploadView> {
    this.requireStorage();
    // Sessions expirées (tous comptes) et session précédente du candidat : morceaux libérés (déclencheur).
    await this.pool.query("DELETE FROM video_uploads WHERE expires_at < now() OR user_id = $1", [
      candidate.userId,
    ]);
    const { rows } = await this.pool.query<UploadRow>(
      `INSERT INTO video_uploads (user_id, size_bytes, mime_type) VALUES ($1, $2, $3)
       RETURNING id, user_id, size_bytes, mime_type, received_bytes, expires_at`,
      [candidate.userId, input.sizeBytes, input.mimeType],
    );
    await this.media.purgeReleased();
    const row = rows[0];
    if (row === undefined) throw new Error("session non créée");
    return view(row);
  }

  async status(candidate: CandidateIdentity, id: string): Promise<VideoUploadView> {
    return view(await this.find(this.pool, candidate, id));
  }

  /** Ajoute le morceau commençant à `position` ; 409 avec la position attendue si elle diffère. */
  async append(
    candidate: CandidateIdentity,
    id: string,
    position: number,
    bytes: Buffer,
  ): Promise<VideoUploadView> {
    const storage = this.requireStorage();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const row = await this.find(client, candidate, id, true);
      const received = Number(row.received_bytes);
      if (position !== received) {
        throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
          errors: [{ path: "position", code: "unexpected_position" }],
          receivedBytes: received,
        });
      }
      if (
        bytes.length === 0 ||
        bytes.length > UPLOAD_CHUNK_MAX_BYTES ||
        position + bytes.length > Number(row.size_bytes)
      ) {
        throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
          errors: [{ path: "body", code: "invalid_chunk_size" }],
        });
      }
      const key = `candidate-media/${randomUUID()}`;
      await this.mediaRepository.markUploadPending(key);
      try {
        await storage.put(key, bytes, "application/octet-stream");
      } catch {
        await this.media.discard(key);
        throw storageUnavailable();
      }
      await client.query(
        "INSERT INTO video_upload_chunks (upload_id, position, size_bytes, storage_key) VALUES ($1, $2, $3, $4)",
        [id, position, bytes.length, key],
      );
      const { rows } = await client.query<UploadRow>(
        `UPDATE video_uploads SET received_bytes = received_bytes + $2 WHERE id = $1
         RETURNING id, user_id, size_bytes, mime_type, received_bytes, expires_at`,
        [id, bytes.length],
      );
      await this.mediaRepository.confirmUpload(client, key);
      await client.query("COMMIT");
      const updated = rows[0];
      if (updated === undefined) throw notFound();
      return view(updated);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /** Vidéo complète, reconstituée comme un fichier envoyé en une fois ; 409 si incomplète. */
  async assemble(candidate: CandidateIdentity, id: string): Promise<UploadedMedia> {
    const storage = this.requireStorage();
    const row = await this.find(this.pool, candidate, id);
    const size = Number(row.size_bytes);
    if (Number(row.received_bytes) !== size) {
      throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
        errors: [{ path: "uploadId", code: "upload_incomplete" }],
        receivedBytes: Number(row.received_bytes),
      });
    }
    const { rows } = await this.pool.query<{ storage_key: string; size_bytes: number }>(
      "SELECT storage_key, size_bytes FROM video_upload_chunks WHERE upload_id = $1 ORDER BY position",
      [id],
    );
    const parts: Buffer[] = [];
    for (const chunk of rows) {
      let bytes: Buffer | null;
      try {
        bytes = await storage.get(chunk.storage_key);
      } catch {
        throw storageUnavailable();
      }
      if (bytes === null || bytes.length !== chunk.size_bytes) throw storageUnavailable();
      parts.push(bytes);
    }
    const buffer = Buffer.concat(parts);
    if (buffer.length !== size) throw storageUnavailable();
    return {
      buffer,
      size,
      mimetype: row.mime_type,
      originalname: row.mime_type === "video/quicktime" ? "video.mov" : "video.mp4",
    };
  }

  /** Session utilisée (vidéo enregistrée) : supprimée, morceaux libérés. */
  async finish(candidate: CandidateIdentity, id: string): Promise<void> {
    await this.pool.query("DELETE FROM video_uploads WHERE id = $1 AND user_id = $2", [
      id,
      candidate.userId,
    ]);
    await this.media.purgeReleased();
  }

  private async find(
    db: pg.Pool | pg.PoolClient,
    candidate: CandidateIdentity,
    id: string,
    lock = false,
  ): Promise<UploadRow> {
    const { rows } = await db.query<UploadRow>(
      `SELECT id, user_id, size_bytes, mime_type, received_bytes, expires_at FROM video_uploads
       WHERE id = $1 AND user_id = $2 AND expires_at > now()${lock ? " FOR UPDATE" : ""}`,
      [id, candidate.userId],
    );
    const row = rows[0];
    if (row === undefined) throw notFound();
    return row;
  }

  private requireStorage(): MediaStorage {
    if (this.storage === null) throw storageUnavailable();
    return this.storage;
  }
}
