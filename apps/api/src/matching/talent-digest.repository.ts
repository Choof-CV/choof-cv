import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import type { Queryable } from "../candidate-jobs/candidate-jobs.repository.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { VISIBLE_TO_COMPANY } from "../recruiter/recruiter-discovery.repository.js";
import type { TalentDigestFrequency } from "./matching.schemas.js";

/** Fuseau des envois : marché initial, le Maroc (CDC §2). */
export const TALENT_DIGEST_TIME_ZONE = "Africa/Casablanca";
/** Heure locale à partir de laquelle une période est envoyée (jamais la nuit). */
export const TALENT_DIGEST_HOUR = 9;

/**
 * Début de la période en cours (heure locale du Maroc) pour la fréquence `${frequency}` à l'instant `${now}` : chaque
 * jour à 9 h, ou chaque lundi à 9 h. Avant 9 h, la période en cours n'a pas commencé (aucun envoi la nuit).
 */
const PERIOD_START = (frequency: string, now: string) =>
  `((CASE ${frequency} WHEN 'DAILY' THEN date_trunc('day', ${now} AT TIME ZONE '${TALENT_DIGEST_TIME_ZONE}')
      ELSE date_trunc('week', ${now} AT TIME ZONE '${TALENT_DIGEST_TIME_ZONE}') END
    + interval '${String(TALENT_DIGEST_HOUR)} hours') AT TIME ZONE '${TALENT_DIGEST_TIME_ZONE}')`;

export interface DueDigestRow {
  recruiter_user_id: string;
  company_id: string;
  frequency: Exclude<TalentDigestFrequency, "OFF">;
  checked_at: Date | null;
}

/**
 * « Nouveaux talents pour vous » (D-074) : réglage du recruteur, recruteurs dont la période est due, nouveaux CV
 * vidéo visibles par l'entreprise, notification. Aucune donnée de popularité n'est lue.
 */
@Injectable()
export class TalentDigestRepository {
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

  async frequency(recruiterUserId: string): Promise<TalentDigestFrequency> {
    const { rows } = await this.pool.query<{ frequency: TalentDigestFrequency }>(
      "SELECT frequency FROM recruiter_talent_digests WHERE recruiter_user_id = $1",
      [recruiterUserId],
    );
    return rows[0]?.frequency ?? "WEEKLY";
  }

  async setFrequency(recruiterUserId: string, frequency: TalentDigestFrequency): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiter_talent_digests (recruiter_user_id, frequency) VALUES ($1, $2)
       ON CONFLICT (recruiter_user_id) DO UPDATE SET frequency = EXCLUDED.frequency, updated_at = now()`,
      [recruiterUserId, frequency],
    );
  }

  /**
   * Recruteurs actifs, membres d'une entreprise ni refusée ni restreinte (Lot 3.K), fréquence active, dont la période
   * en cours a commencé et n'a pas encore été examinée. Par compte croissant, au plus `$2`.
   */
  async due(now: Date, limit: number): Promise<DueDigestRow[]> {
    const frequency = "COALESCE(d.frequency, 'WEEKLY')";
    const { rows } = await this.pool.query<DueDigestRow>(
      `SELECT u.id AS recruiter_user_id, m.company_id, ${frequency} AS frequency, d.checked_at
       FROM users u
         JOIN company_members m ON m.user_id = u.id
         JOIN companies c ON c.id = m.company_id
         LEFT JOIN recruiter_talent_digests d ON d.recruiter_user_id = u.id
       WHERE u.role = 'RECRUITER' AND u.status = 'ACTIVE'
         AND c.verification_status NOT IN ('REJECTED', 'RESTRICTED')
         AND ${frequency} <> 'OFF'
         AND $1::timestamptz >= ${PERIOD_START(frequency, "$1::timestamptz")}
         AND (d.checked_at IS NULL OR d.checked_at < ${PERIOD_START(frequency, "$1::timestamptz")})
       ORDER BY u.id LIMIT $2`,
      [now, limit],
    );
    return rows;
  }

  /**
   * Verrouille le réglage du recruteur (créé au besoin) et renvoie son dernier examen : plusieurs processus
   * n'examinent jamais la même période (le second constate un `checked_at` changé).
   */
  async lock(db: Queryable, recruiterUserId: string): Promise<{ checked_at: Date | null }> {
    await db.query(
      `INSERT INTO recruiter_talent_digests (recruiter_user_id) VALUES ($1)
       ON CONFLICT (recruiter_user_id) DO NOTHING`,
      [recruiterUserId],
    );
    const { rows } = await db.query<{ checked_at: Date | null }>(
      "SELECT checked_at FROM recruiter_talent_digests WHERE recruiter_user_id = $1 FOR UPDATE",
      [recruiterUserId],
    );
    return rows[0] ?? { checked_at: null };
  }

  /**
   * Candidats dont un CV vidéo a été publié dans `]$3, $4]`, visibles par l'entreprise `$1` (même règle que le fil :
   * visibilité, blocage, compte suspendu) et non ignorés par le recruteur `$2`. Les plus récents d'abord, au plus `$5`.
   */
  async newTalents(
    companyId: string,
    recruiterUserId: string,
    since: Date,
    until: Date,
    limit: number,
  ): Promise<string[]> {
    const { rows } = await this.pool.query<{ user_id: string }>(
      `SELECT v.user_id FROM video_cvs v JOIN candidate_profiles p ON p.user_id = v.user_id
       WHERE ${VISIBLE_TO_COMPANY("v", "p")} AND v.published_at > $3 AND v.published_at <= $4
         AND NOT EXISTS (SELECT 1 FROM recruiter_candidate_dismissals d
                         WHERE d.recruiter_user_id = $2 AND d.candidate_user_id = v.user_id)
       GROUP BY v.user_id ORDER BY max(v.published_at) DESC, v.user_id LIMIT $5`,
      [companyId, recruiterUserId, since, until, limit],
    );
    return rows.map((row) => row.user_id);
  }

  async notify(
    db: Queryable,
    input: { recruiterUserId: string; companyId: string; jobOfferId: string | null; count: number },
  ): Promise<void> {
    await db.query(
      `INSERT INTO notifications (user_id, type, company_id, job_offer_id, data, push_status)
       VALUES ($1, 'TALENT_DIGEST', $2, $3, $4, 'PENDING')`,
      [
        input.recruiterUserId,
        input.companyId,
        input.jobOfferId,
        JSON.stringify({ count: input.count }),
      ],
    );
  }

  async markChecked(db: Queryable, recruiterUserId: string, at: Date): Promise<void> {
    await db.query(
      `UPDATE recruiter_talent_digests SET checked_at = $2 WHERE recruiter_user_id = $1`,
      [recruiterUserId, at],
    );
  }
}
