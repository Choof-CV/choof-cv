import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { Role } from "../auth/auth.constants.js";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { type NotificationRow, NotificationsRepository } from "./notifications.repository.js";
import type {
  DeviceInput,
  NotificationsQuery,
  NotificationView,
  UnreadView,
} from "./notifications.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };

/** Vue d'une notification selon le rôle : entreprise pour le candidat, candidat pour l'entreprise. */
export function notificationView(row: NotificationRow, role: Role): NotificationView {
  const withdrawn = row.application_status === "WITHDRAWN";
  return {
    id: row.id,
    type: row.type,
    read: row.read_at !== null,
    createdAt: row.notified_at.toISOString(),
    count:
      row.type === "MESSAGE"
        ? (row.data.count ?? 1)
        : row.type === "TALENT_DIGEST"
          ? (row.data.count ?? 0)
          : null,
    // Statut : candidature, invitation, ou décision de l'administration (entreprise, CV vidéo, signalement).
    status:
      row.type === "MESSAGE" ||
      row.type === "APPLICATION_RECEIVED" ||
      row.type === "APPLICATION_WITHDRAWN" ||
      row.type === "INVITATION" ||
      row.type === "SPEED_MEETING" ||
      row.type === "ANNOUNCEMENT" ||
      row.type === "JOB_OFFER_REMOVED" ||
      row.type === "SKILL_PROPOSAL" ||
      row.type === "TALENT_DIGEST"
        ? null
        : ((row.data.status ?? null) as NotificationView["status"]),
    invitationKind:
      row.type === "INVITATION" || row.type === "INVITATION_RESPONSE"
        ? ((row.data.kind ?? null) as NotificationView["invitationKind"])
        : null,
    target: {
      conversationId: row.conversation_id,
      applicationId: row.application_id,
      invitationId: row.invitation_id,
      videoCvId: row.video_cv_id,
      reportId: row.report_id,
      speedMeetingId: row.speed_meeting_id,
      jobOfferId: row.job_offer_id,
    },
    jobTitle: row.job_title,
    companyName: role === "CANDIDATE" ? row.company_name : null,
    // Candidature retirée : plus d'information du candidat pour l'entreprise (règle prudente O-041).
    candidateName: role === "RECRUITER" && !withdrawn ? row.candidate_name : null,
    speedMeeting:
      row.type === "SPEED_MEETING" && row.speed_meeting !== null
        ? {
            kind: row.data.kind as NonNullable<NotificationView["speedMeeting"]>["kind"],
            ...row.speed_meeting,
            decision: (row.data.decision ?? null) as NonNullable<
              NotificationView["speedMeeting"]
            >["decision"],
          }
        : null,
    announcement:
      row.type === "ANNOUNCEMENT"
        ? { title: row.data.title ?? "", body: row.data.body ?? "" }
        : null,
    removalReason: row.type === "JOB_OFFER_REMOVED" ? (row.data.reason ?? null) : null,
    skillProposal:
      row.type === "SKILL_PROPOSAL"
        ? {
            label: row.data.label ?? "",
            status: row.data.status === "APPROVED" ? "APPROVED" : "REJECTED",
            addedToProfile: row.data.addedToProfile === true,
            reason: row.data.reason ?? null,
          }
        : null,
  };
}

/**
 * Notifications du compte connecté (Lot 3.J, CDC §9.2) et appareils push. Le compte est TOUJOURS celui de la
 * session ; les notifications sont créées par la base, jamais par une requête du client.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(NotificationsRepository) private readonly repository: NotificationsRepository,
  ) {}

  async list(
    session: AuthenticatedSession,
    query: NotificationsQuery,
  ): Promise<Page<NotificationView>> {
    return toPage(await this.repository.list(session.user.id, query), query.limit, (row) =>
      notificationView(row, session.user.role),
    );
  }

  async unread(session: AuthenticatedSession): Promise<UnreadView> {
    const counts = await this.repository.unread(session.user.id);
    return {
      unread: counts.unread,
      unreadMessages: counts.unread_messages,
      unreadSpeedMeetings: counts.unread_speed_meetings,
    };
  }

  async markRead(session: AuthenticatedSession, id: string): Promise<NotificationView> {
    if (!(await this.repository.markRead(session.user.id, id))) {
      throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    }
    const row = await this.repository.find(session.user.id, id);
    if (row === undefined) throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    return notificationView(row, session.user.role);
  }

  async markAllRead(session: AuthenticatedSession): Promise<void> {
    await this.repository.markAllRead(session.user.id);
  }

  async registerDevice(session: AuthenticatedSession, device: DeviceInput): Promise<void> {
    await this.repository.registerDevice(session.user.id, session.sessionId, device);
  }

  async removeDevice(session: AuthenticatedSession, token: string): Promise<void> {
    await this.repository.removeDevice(session.user.id, token);
  }
}
