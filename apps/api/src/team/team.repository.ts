import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import { VISIBLE_TO_COMPANY } from "../recruiter/recruiter-discovery.repository.js";

type Queryable = pg.Pool | pg.PoolClient;

export interface MemberRow {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  job_title: string | null;
  is_representative: boolean;
}

export interface InvitationRow {
  id: string;
  company_id: string;
  email: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "REVOKED";
  created_at: Date;
  company_name?: string;
}

export interface ShareRow {
  id: string;
  video_cv_id: string;
  first_name: string;
  last_name: string;
  headline: string | null;
  from_name: string;
  to_name: string;
  note: string | null;
  created_at: Date;
  read_at: Date | null;
}

const NAME = (m: string) =>
  `COALESCE(NULLIF(btrim(COALESCE(${m}.first_name, '') || ' ' || COALESCE(${m}.last_name, '')), ''), 'Recruteur')`;

@Injectable()
export class TeamRepository {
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

  async members(companyId: string): Promise<MemberRow[]> {
    const { rows } = await this.pool.query<MemberRow>(
      `SELECT m.user_id, m.first_name, m.last_name, m.job_title, m.is_representative
       FROM company_members m JOIN users u ON u.id = m.user_id
       WHERE m.company_id = $1 AND u.status = 'ACTIVE'
       ORDER BY m.is_representative DESC, m.created_at, m.user_id`,
      [companyId],
    );
    return rows;
  }

  async member(
    companyId: string,
    userId: string,
    db: Queryable = this.pool,
  ): Promise<MemberRow | undefined> {
    const { rows } = await db.query<MemberRow>(
      `SELECT m.user_id, m.first_name, m.last_name, m.job_title, m.is_representative
       FROM company_members m JOIN users u ON u.id = m.user_id
       WHERE m.company_id = $1 AND m.user_id = $2 AND u.status = 'ACTIVE'`,
      [companyId, userId],
    );
    return rows[0];
  }

  async pendingInvitations(companyId: string): Promise<InvitationRow[]> {
    const { rows } = await this.pool.query<InvitationRow>(
      `SELECT id, company_id, email, status, created_at FROM company_member_invitations
       WHERE company_id = $1 AND status = 'PENDING' ORDER BY created_at DESC LIMIT 100`,
      [companyId],
    );
    return rows;
  }

  /** L'adresse appartient déjà à un membre de cette entreprise. */
  async emailIsMember(db: Queryable, companyId: string, email: string): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM company_members m JOIN users u ON u.id = m.user_id
       WHERE m.company_id = $1 AND lower(u.email) = $2`,
      [companyId, email],
    );
    return (rowCount ?? 0) > 0;
  }

  async invite(
    db: Queryable,
    companyId: string,
    email: string,
    inviterId: string,
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO company_member_invitations (company_id, email, invited_by_user_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [companyId, email, inviterId],
    );
    return rows[0]?.id ?? "";
  }

  async setInvitationStatus(
    db: Queryable,
    id: string,
    status: "ACCEPTED" | "DECLINED" | "REVOKED",
  ): Promise<boolean> {
    const { rowCount } = await db.query(
      `UPDATE company_member_invitations SET status = $2, responded_at = now()
       WHERE id = $1 AND status = 'PENDING'`,
      [id, status],
    );
    return (rowCount ?? 0) > 0;
  }

  async lockInvitation(db: Queryable, id: string): Promise<InvitationRow | undefined> {
    const { rows } = await db.query<InvitationRow>(
      `SELECT id, company_id, email, status, created_at FROM company_member_invitations WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return rows[0];
  }

  /** Invitations en attente pour l'adresse vérifiée du compte (entreprises non restreintes). */
  async receivedInvitations(userId: string): Promise<InvitationRow[]> {
    const { rows } = await this.pool.query<InvitationRow>(
      `SELECT i.id, i.company_id, i.email, i.status, i.created_at, c.name AS company_name
       FROM company_member_invitations i
       JOIN users u ON u.id = $1 AND u.email IS NOT NULL AND lower(u.email) = i.email AND u.verified_at IS NOT NULL
       JOIN companies c ON c.id = i.company_id AND c.verification_status NOT IN ('REJECTED', 'RESTRICTED')
       WHERE i.status = 'PENDING' ORDER BY i.created_at DESC`,
      [userId],
    );
    return rows;
  }

  async userEmail(db: Queryable, userId: string): Promise<string | null> {
    const { rows } = await db.query<{ email: string | null }>(
      "SELECT lower(email) AS email FROM users WHERE id = $1 AND verified_at IS NOT NULL",
      [userId],
    );
    return rows[0]?.email ?? null;
  }

  async addMember(
    db: Queryable,
    companyId: string,
    userId: string,
    person: { firstName: string; lastName: string; jobTitle: string },
  ): Promise<void> {
    await db.query(
      `INSERT INTO company_members (company_id, user_id, first_name, last_name, job_title, is_representative)
       VALUES ($1, $2, $3, $4, $5, false)`,
      [companyId, userId, person.firstName, person.lastName, person.jobTitle],
    );
  }

  async removeMember(db: Queryable, companyId: string, userId: string): Promise<void> {
    await db.query(
      "DELETE FROM company_members WHERE company_id = $1 AND user_id = $2 AND NOT is_representative",
      [companyId, userId],
    );
    // Ses partages reçus ne concernent plus l'entreprise.
    await db.query("DELETE FROM team_shares WHERE company_id = $1 AND to_user_id = $2", [
      companyId,
      userId,
    ]);
  }

  // Partages.

  /** Profil visible par l'entreprise (mêmes règles que le fil des talents). */
  async visibleVideo(
    companyId: string,
    recruiterUserId: string,
    videoCvId: string,
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `SELECT 1 FROM video_cvs v JOIN candidate_profiles p ON p.user_id = v.user_id
       WHERE v.id = $3 AND $2::uuid IS NOT NULL AND ${VISIBLE_TO_COMPANY("v", "p")}`,
      [companyId, recruiterUserId, videoCvId],
    );
    return (rowCount ?? 0) > 0;
  }

  async share(
    companyId: string,
    input: { videoCvId: string; fromUserId: string; toUserId: string; note: string | null },
  ): Promise<string> {
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO team_shares (company_id, video_cv_id, from_user_id, to_user_id, note)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [companyId, input.videoCvId, input.fromUserId, input.toUserId, input.note],
    );
    return rows[0]?.id ?? "";
  }

  /** Partages reçus ou envoyés, seulement pour les profils encore visibles de l'entreprise. */
  async shares(companyId: string, userId: string, box: "received" | "sent"): Promise<ShareRow[]> {
    const { rows } = await this.pool.query<ShareRow>(
      `SELECT s.id, s.video_cv_id, p.first_name, p.last_name, p.headline, ${NAME("fm")} AS from_name,
         ${NAME("tm")} AS to_name, s.note, s.created_at, s.read_at
       FROM team_shares s
       JOIN video_cvs v ON v.id = s.video_cv_id
       JOIN candidate_profiles p ON p.user_id = v.user_id
       LEFT JOIN company_members fm ON fm.company_id = s.company_id AND fm.user_id = s.from_user_id
       LEFT JOIN company_members tm ON tm.company_id = s.company_id AND tm.user_id = s.to_user_id
       WHERE s.company_id = $1 AND ${box === "received" ? "s.to_user_id" : "s.from_user_id"} = $2
         AND ${VISIBLE_TO_COMPANY("v", "p")}
       ORDER BY s.created_at DESC, s.id LIMIT 100`,
      [companyId, userId],
    );
    return rows;
  }

  async markRead(companyId: string, userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE team_shares SET read_at = COALESCE(read_at, now())
       WHERE id = $1 AND company_id = $2 AND to_user_id = $3`,
      [id, companyId, userId],
    );
    return (rowCount ?? 0) > 0;
  }
}
