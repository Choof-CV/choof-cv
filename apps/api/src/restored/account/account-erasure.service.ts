import { IdentityAdministrationStore } from "../identity-administration.store.js";
import { Inject, Injectable, HttpStatus } from "@nestjs/common";
import type pg from "pg";
import { AnalyticsStore } from "../analytics/analytics.store.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ErrorCode } from "../common/errors/problem-details.js";

const conflict = (code: string) =>
  new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
    errors: [{ path: "erasure", code }],
  });

/** Explicit administrator erasure; never a timer inventing a retention policy. */
@Injectable()
export class AccountErasureService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(AnalyticsStore) private readonly analytics: AnalyticsStore,
    @Inject(IdentityAdministrationStore)
    private readonly currentIdentity: IdentityAdministrationStore,
  ) {}

  async erase(
    requestId: string,
    actorId: string,
  ): Promise<{ completed: boolean; pendingMedia: number }> {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      // Prevent a simultaneous report from being created after the evidence check and before deletion.
      await db.query("LOCK TABLE reports IN SHARE ROW EXCLUSIVE MODE");
      const requests = await db.query<{ user_id: string | null; kind: string; status: string }>(
        "SELECT user_id,kind,status FROM data_requests WHERE id=$1 FOR UPDATE",
        [requestId],
      );
      const request = requests.rows[0];
      if (!request) throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
      if (request.kind !== "DELETION" || request.status === "CANCELLED")
        throw conflict("invalid_status");
      const jobs = await db.query("SELECT request_id FROM data_erasure_jobs WHERE request_id=$1", [
        requestId,
      ]);
      if (jobs.rowCount === 0) {
        if (request.status !== "PENDING" || request.user_id === null)
          throw conflict("invalid_status");
        const userId = request.user_id;
        const user = await db.query(
          "SELECT id FROM users WHERE id=$1 AND status='DELETION_PENDING' FOR UPDATE",
          [userId],
        );
        if (user.rowCount !== 1) throw conflict("invalid_status");
        if (
          (
            await db.query(
              "SELECT 1 FROM video_cvs WHERE user_id=$1 AND status='PROCESSING' LIMIT 1",
              [userId],
            )
          ).rowCount
        )
          throw conflict("video_processing_in_progress");
        // Company data and other people's recruitment records require an explicit ownership/retention review.
        if (
          (await db.query("SELECT 1 FROM company_members WHERE user_id=$1 LIMIT 1", [userId]))
            .rowCount
        )
          throw conflict("company_retention_review_required");
        const hold = await db.query(
          `SELECT 1 FROM reports r WHERE r.reporter_user_id=$1
          OR r.evidence::text LIKE '%' || $1::text || '%'
          OR (r.target_type='VIDEO_CV' AND r.target_id IN (SELECT id FROM video_cvs WHERE user_id=$1))
          OR (r.target_type='CONVERSATION' AND r.target_id IN (SELECT id FROM conversations WHERE candidate_user_id=$1 OR opened_by_user_id=$1))
          OR (r.target_type='MESSAGE' AND r.target_id IN (SELECT m.id FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.sender_user_id=$1 OR c.candidate_user_id=$1)) LIMIT 1`,
          [userId],
        );
        if (hold.rowCount) throw conflict("report_evidence_hold");
        const audit = await db.query(
          `SELECT 1 FROM moderation_decisions WHERE
          (object_type='USER' AND object_id=$1) OR (object_type='VIDEO_CV' AND object_id IN(SELECT id FROM video_cvs WHERE user_id=$1))
          OR (object_type='DATA_REQUEST' AND object_id IN(SELECT id FROM data_requests WHERE user_id=$1)) LIMIT 1`,
          [userId],
        );
        if (audit.rowCount) throw conflict("audit_retention_review_required");
        const keys = await db.query<{ key: string }>(
          `SELECT storage_key AS key FROM candidate_media WHERE user_id=$1
          UNION SELECT video_key FROM video_cvs WHERE user_id=$1 UNION SELECT thumbnail_key FROM video_cvs WHERE user_id=$1
          UNION SELECT video_key FROM applications WHERE user_id=$1 UNION SELECT thumbnail_key FROM applications WHERE user_id=$1
          UNION SELECT cv_key FROM applications WHERE user_id=$1 AND cv_key IS NOT NULL
          UNION SELECT m.attachment_key FROM messages m JOIN conversations c ON c.id=m.conversation_id
            WHERE m.attachment_key IS NOT NULL AND (m.sender_user_id=$1 OR c.candidate_user_id=$1)`,
          [userId],
        );
        if (keys.rows.length > 0 && this.storage === null)
          throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE);
        await db.query("INSERT INTO data_erasure_jobs(request_id,actor_user_id) VALUES($1,$2)", [
          requestId,
          actorId,
        ]);
        for (const { key } of keys.rows)
          await db.query("INSERT INTO data_erasure_media(request_id,storage_key) VALUES($1,$2)", [
            requestId,
            key,
          ]);
        // Delete owned data through existing media-release cascades; detach the deidentified consent proofs.
        await db.query("DELETE FROM messages WHERE sender_user_id=$1", [userId]);
        await db.query("DELETE FROM notifications WHERE data::text LIKE '%' || $1::text || '%'", [
          userId,
        ]);
        await db.query("DELETE FROM candidate_profiles WHERE user_id=$1", [userId]);
        // Événements analytiques du compte : retrouvés par son pseudonyme, supprimés avec lui.
        await db.query("DELETE FROM analytics_events WHERE actor_hash=$1", [
          await this.analytics.pseudonym(userId),
        ]);
        await db.query("UPDATE data_requests SET note=NULL WHERE user_id=$1", [userId]);
        await this.currentIdentity.erase(db, userId);
        await db.query("DELETE FROM users WHERE id=$1", [userId]);
        await db.query("UPDATE data_requests SET note=NULL WHERE user_id IS NULL AND id=$1", [
          requestId,
        ]);
      }
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }

    // Database removal is irreversible, but failures remain pending and are safely retryable.
    const keys = await this.pool.query<{ storage_key: string }>(
      "SELECT storage_key FROM data_erasure_media WHERE request_id=$1",
      [requestId],
    );
    for (const { storage_key: key } of keys.rows) {
      try {
        const references = await this.pool.query(
          "SELECT 1 FROM media_storage_references WHERE storage_key=$1 LIMIT 1",
          [key],
        );
        if (references.rowCount || this.storage === null) continue;
        await this.storage.delete(key);
        if ((await this.storage.get(key)) !== null) continue;
        await this.pool.query(
          "DELETE FROM data_erasure_media WHERE request_id=$1 AND storage_key=$2",
          [requestId, key],
        );
        await this.pool.query("DELETE FROM media_storage_deletions WHERE storage_key=$1", [key]);
      } catch {
        /* Storage failure: leave durable work and request pending; never claim completion. */
      }
    }
    const pending = await this.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM data_erasure_media WHERE request_id=$1",
      [requestId],
    );
    const pendingMedia = pending.rows[0]?.n ?? 1;
    if (pendingMedia === 0) {
      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        const complete = await client.query(
          "UPDATE data_erasure_jobs SET completed_at=now() WHERE request_id=$1 AND completed_at IS NULL RETURNING request_id",
          [requestId],
        );
        if (complete.rowCount) {
          await client.query(
            "UPDATE data_requests SET status='COMPLETED',handled_at=now(),handled_by_user_id=$2,note='Effacement applicatif et médias terminé.' WHERE id=$1",
            [requestId, actorId],
          );
          await client.query(
            "INSERT INTO moderation_decisions(object_type,object_id,decision,reason,moderator_user_id,moderator_role) VALUES('DATA_REQUEST',$1,'REMOVE','Effacement applicatif et médias terminé.',$2,'ADMIN')",
            [requestId, actorId],
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    return { completed: pendingMedia === 0, pendingMedia };
  }
}
