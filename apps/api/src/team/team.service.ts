import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CompanyService } from "../recruiter/company.service.js";
import { TeamRepository } from "./team.repository.js";
import type { ReceivedInvitationView, TeamShareView, TeamView } from "./team.schemas.js";

const issue = (status: HttpStatus, code: ErrorCode, errors: ValidationIssue[]) =>
  new ProblemException(status, code, { errors });
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const conflict = (path: string, code: string) =>
  issue(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [{ path, code }]);
const forbidden = (path: string, code: string) =>
  issue(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, [{ path, code }]);
const invalid = (path: string, code: string) =>
  issue(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, [{ path, code }]);
const isUnique = (error: unknown) => (error as { code?: string }).code === "23505";

/**
 * Équipe de l'entreprise (CDC §7.2) : le représentant invite des collègues par e-mail ; un recruteur sans entreprise
 * accepte depuis son compte vérifié portant cette adresse ; tout membre partage un profil visible de l'entreprise
 * avec un collègue, avec un mot.
 */
@Injectable()
export class TeamService {
  constructor(
    @Inject(TeamRepository) private readonly team: TeamRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
  ) {}

  async get(recruiter: RecruiterIdentity): Promise<TeamView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const me = await this.team.member(companyId, recruiter.userId);
    const canManage = me?.is_representative === true;
    const [members, invitations] = await Promise.all([
      this.team.members(companyId),
      canManage ? this.team.pendingInvitations(companyId) : Promise.resolve([]),
    ]);
    return {
      members: members.map((m) => ({
        userId: m.user_id,
        firstName: m.first_name,
        lastName: m.last_name,
        jobTitle: m.job_title,
        isRepresentative: m.is_representative,
        isMe: m.user_id === recruiter.userId,
      })),
      invitations: invitations.map((i) => ({
        id: i.id,
        email: i.email,
        status: i.status,
        createdAt: i.created_at.toISOString(),
      })),
      canManage,
    };
  }

  private async representativeCompany(recruiter: RecruiterIdentity): Promise<string> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    if ((await this.team.member(companyId, recruiter.userId))?.is_representative !== true) {
      throw forbidden("company", "not_representative");
    }
    return companyId;
  }

  async invite(recruiter: RecruiterIdentity, email: string): Promise<TeamView> {
    const companyId = await this.representativeCompany(recruiter);
    await this.team.transaction(async (db) => {
      if (await this.team.emailIsMember(db, companyId, email))
        throw conflict("email", "already_member");
      try {
        await this.team.invite(db, companyId, email, recruiter.userId);
      } catch (error) {
        if (isUnique(error)) throw conflict("email", "already_invited");
        throw error;
      }
    });
    return this.get(recruiter);
  }

  async revoke(recruiter: RecruiterIdentity, id: string): Promise<TeamView> {
    const companyId = await this.representativeCompany(recruiter);
    await this.team.transaction(async (db) => {
      const invitation = await this.team.lockInvitation(db, id);
      if (invitation === undefined || invitation.company_id !== companyId) throw notFound();
      if (!(await this.team.setInvitationStatus(db, id, "REVOKED"))) {
        throw conflict("status", "not_pending");
      }
    });
    return this.get(recruiter);
  }

  async removeMember(recruiter: RecruiterIdentity, userId: string): Promise<TeamView> {
    const companyId = await this.representativeCompany(recruiter);
    if (userId === recruiter.userId) throw conflict("member", "self");
    await this.team.transaction(async (db) => {
      const member = await this.team.member(companyId, userId, db);
      if (member === undefined) throw notFound();
      await this.team.removeMember(db, companyId, userId);
    });
    return this.get(recruiter);
  }

  // Invitations reçues.

  async received(recruiter: RecruiterIdentity): Promise<ReceivedInvitationView[]> {
    return (await this.team.receivedInvitations(recruiter.userId)).map((i) => ({
      id: i.id,
      company: { id: i.company_id, name: i.company_name ?? "" },
      createdAt: i.created_at.toISOString(),
    }));
  }

  /** Rejoindre l'entreprise : adresse vérifiée du compte identique, et pas déjà membre d'une entreprise. */
  async accept(
    recruiter: RecruiterIdentity,
    id: string,
    person: { firstName: string; lastName: string; jobTitle: string },
  ): Promise<void> {
    await this.team.transaction(async (db) => {
      const invitation = await this.team.lockInvitation(db, id);
      const email = await this.team.userEmail(db, recruiter.userId);
      if (invitation === undefined || email === null || invitation.email !== email)
        throw notFound();
      if (invitation.status !== "PENDING") throw conflict("status", "not_pending");
      if (
        !["PENDING", "VERIFIED"].includes(
          (await this.company.verificationStatus(invitation.company_id, db)) ?? "",
        )
      ) {
        throw conflict("company", "restricted");
      }
      try {
        await this.team.addMember(db, invitation.company_id, recruiter.userId, person);
      } catch (error) {
        // Une seule entreprise par recruteur.
        if (isUnique(error)) throw conflict("company", "exists");
        throw error;
      }
      await this.team.setInvitationStatus(db, id, "ACCEPTED");
    });
  }

  async decline(recruiter: RecruiterIdentity, id: string): Promise<void> {
    await this.team.transaction(async (db) => {
      const invitation = await this.team.lockInvitation(db, id);
      const email = await this.team.userEmail(db, recruiter.userId);
      if (invitation === undefined || email === null || invitation.email !== email)
        throw notFound();
      if (!(await this.team.setInvitationStatus(db, id, "DECLINED")))
        throw conflict("status", "not_pending");
    });
  }

  // Partages.

  async share(
    recruiter: RecruiterIdentity,
    input: { videoCvId: string; toUserId: string; note: string | null },
  ): Promise<TeamShareView[]> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    if (input.toUserId === recruiter.userId) throw invalid("toUserId", "self");
    if ((await this.team.member(companyId, input.toUserId)) === undefined)
      throw invalid("toUserId", "not_member");
    if (!(await this.team.visibleVideo(companyId, recruiter.userId, input.videoCvId)))
      throw notFound();
    await this.team.share(companyId, { ...input, fromUserId: recruiter.userId });
    return this.shares(recruiter, "sent");
  }

  async shares(recruiter: RecruiterIdentity, box: "received" | "sent"): Promise<TeamShareView[]> {
    const companyId = await this.company.requireCompanyId(recruiter);
    return (await this.team.shares(companyId, recruiter.userId, box)).map((row) => ({
      id: row.id,
      videoCvId: row.video_cv_id,
      candidate: { firstName: row.first_name, lastName: row.last_name, headline: row.headline },
      from: row.from_name,
      to: row.to_name,
      note: row.note,
      createdAt: row.created_at.toISOString(),
      read: row.read_at !== null,
    }));
  }

  async markRead(recruiter: RecruiterIdentity, id: string): Promise<void> {
    const companyId = await this.company.requireCompanyId(recruiter);
    if (!(await this.team.markRead(companyId, recruiter.userId, id))) throw notFound();
  }
}
