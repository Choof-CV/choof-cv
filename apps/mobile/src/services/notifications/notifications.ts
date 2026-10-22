import type { ApiClient } from "../api/client.ts";
import {
  expectShape,
  isNullableText,
  isNumber,
  isOneOf,
  isPageOf,
  isRecord,
  isText,
} from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import { APPLICATION_STATUSES, type Page } from "../jobs/types.ts";
import { INVITATION_KINDS, INVITATION_STATUSES } from "../messaging/types.ts";
import { SPEED_MEETING_DECISIONS } from "../speedMeetings/types.ts";
import {
  type AppNotification,
  DECISION_STATUSES,
  NOTIFICATION_TYPES,
  type PushPlatform,
  SPEED_MEETING_NOTIFICATION_KINDS,
  type UnreadCounts,
} from "./types.ts";

// Contrôle des réponses (forme inattendue → erreur `parse`).

function isSpeedMeetingPart(value: unknown): boolean {
  return (
    value === null ||
    (isRecord(value) &&
      isOneOf(SPEED_MEETING_NOTIFICATION_KINDS, value["kind"]) &&
      isText(value["title"]) &&
      isText(value["startsAt"]) &&
      typeof value["urgent"] === "boolean" &&
      (value["decision"] === null || isOneOf(SPEED_MEETING_DECISIONS, value["decision"])))
  );
}

export function isNotification(value: unknown): value is AppNotification {
  if (!isRecord(value)) return false;
  const target = value["target"];
  const status = value["status"];
  return (
    isText(value["id"]) &&
    isOneOf(NOTIFICATION_TYPES, value["type"]) &&
    typeof value["read"] === "boolean" &&
    isText(value["createdAt"]) &&
    (value["count"] === null || isNumber(value["count"])) &&
    (status === null ||
      isOneOf(APPLICATION_STATUSES, status) ||
      isOneOf(INVITATION_STATUSES, status) ||
      isOneOf(DECISION_STATUSES, status)) &&
    (value["invitationKind"] === null || isOneOf(INVITATION_KINDS, value["invitationKind"])) &&
    isRecord(target) &&
    isNullableText(target["conversationId"]) &&
    isNullableText(target["applicationId"]) &&
    isNullableText(target["invitationId"]) &&
    isNullableText(target["videoCvId"]) &&
    isNullableText(target["reportId"]) &&
    isNullableText(target["speedMeetingId"]) &&
    isNullableText(target["jobOfferId"]) &&
    isSpeedMeetingPart(value["speedMeeting"]) &&
    (value["announcement"] === null ||
      (isRecord(value["announcement"]) &&
        isText(value["announcement"]["title"]) &&
        isText(value["announcement"]["body"]))) &&
    isNullableText(value["removalReason"]) &&
    (value["skillProposal"] === null ||
      (isRecord(value["skillProposal"]) &&
        isText(value["skillProposal"]["label"]) &&
        isOneOf(["APPROVED", "REJECTED"] as const, value["skillProposal"]["status"]) &&
        typeof value["skillProposal"]["addedToProfile"] === "boolean" &&
        isNullableText(value["skillProposal"]["reason"]))) &&
    isNullableText(value["jobTitle"]) &&
    isNullableText(value["companyName"]) &&
    isNullableText(value["candidateName"])
  );
}

const isNotificationsPage = (value: unknown): value is Page<AppNotification> =>
  isPageOf(value, isNotification);
const isUnread = (value: unknown): value is UnreadCounts =>
  isRecord(value) &&
  isNumber(value["unread"]) &&
  isNumber(value["unreadMessages"]) &&
  (value["unreadSpeedMeetings"] === undefined ||
    (isNumber(value["unreadSpeedMeetings"]) &&
      Number.isInteger(value["unreadSpeedMeetings"]) &&
      value["unreadSpeedMeetings"] >= 0));
const isOne = (value: unknown): value is { notification: AppNotification } =>
  isRecord(value) && isNotification(value["notification"]);

/** Notifications et appareils push du compte connecté (session : candidat ou recruteur). */
export function createNotificationsApi(client: ApiClient) {
  return {
    list: async (
      token: string,
      options: { cursor?: string | null; unreadOnly?: boolean } = {},
    ): Promise<ApiResult<Page<AppNotification>>> => {
      const params = [
        options.unreadOnly === true ? "unreadOnly=true" : null,
        options.cursor ? `cursor=${encodeURIComponent(options.cursor)}` : null,
        `limit=${String(PAGE_SIZE)}`,
      ].filter((part): part is string => part !== null);
      return expectShape(
        await client.get(`/v1/notifications?${params.join("&")}`, { token }),
        isNotificationsPage,
      );
    },
    unread: async (token: string): Promise<ApiResult<UnreadCounts>> =>
      expectShape(await client.get("/v1/notifications/unread-count", { token }), isUnread),
    read: async (
      token: string,
      id: string,
    ): Promise<ApiResult<{ notification: AppNotification }>> =>
      expectShape(
        await client.post(`/v1/notifications/${encodeURIComponent(id)}/read`, undefined, { token }),
        isOne,
      ),
    readAll: (token: string): Promise<ApiResult<undefined>> =>
      client.post("/v1/notifications/read-all", undefined, { token }),
    registerDevice: (
      token: string,
      platform: PushPlatform,
      deviceToken: string,
    ): Promise<ApiResult<undefined>> =>
      client.post("/v1/devices", { platform, token: deviceToken }, { token }),
    unregisterDevice: (token: string, deviceToken: string): Promise<ApiResult<undefined>> =>
      client.post("/v1/devices/unregister", { token: deviceToken }, { token }),
  };
}

export type NotificationsApi = ReturnType<typeof createNotificationsApi>;

/**
 * Écran ouvert par une notification (ou un push), selon le rôle du compte : conversation, candidature,
 * invitation, onglet « Profil » de l'espace (fiche entreprise vérifiée ou non, CV vidéo refusé par la
 * modération). `null` : aucun écran dédié (la liste des notifications suffit, ex. signalement traité).
 */
export type NotificationTarget =
  | { screen: "Conversation"; params: { conversationId: string } }
  | { screen: "ApplicationDetail"; params: { applicationId: string } }
  | { screen: "RecruiterApplicationDetail"; params: { applicationId: string } }
  | { screen: "InvitationDetail"; params: { invitationId: string } }
  | { screen: "RecruiterInvitations"; params: undefined }
  | { screen: "ProfileTab"; params: undefined }
  | { screen: "TalentsTab"; params: undefined }
  | { screen: "SpeedMeetingDetail"; params: { speedMeetingId: string } }
  | { screen: "RecruiterSpeedMeeting"; params: { speedMeetingId: string } }
  | { screen: "RecruiterJobDetail"; params: { jobId: string } };

export function notificationTarget(
  notification: Pick<AppNotification, "type" | "target">,
  role: "CANDIDATE" | "RECRUITER",
): NotificationTarget | null {
  const { conversationId, applicationId, invitationId } = notification.target;
  switch (notification.type) {
    case "MESSAGE":
      return conversationId === null
        ? null
        : { screen: "Conversation", params: { conversationId } };
    case "APPLICATION_STATUS":
      return role === "CANDIDATE" && applicationId !== null
        ? { screen: "ApplicationDetail", params: { applicationId } }
        : null;
    case "APPLICATION_RECEIVED":
    case "APPLICATION_WITHDRAWN":
      return role === "RECRUITER" && applicationId !== null
        ? { screen: "RecruiterApplicationDetail", params: { applicationId } }
        : null;
    case "INVITATION":
      return role === "CANDIDATE" && invitationId !== null
        ? { screen: "InvitationDetail", params: { invitationId } }
        : null;
    case "INVITATION_RESPONSE":
      return role === "RECRUITER" ? { screen: "RecruiterInvitations", params: undefined } : null;
    case "COMPANY_VERIFICATION":
      return role === "RECRUITER" ? { screen: "ProfileTab", params: undefined } : null;
    case "VIDEO_CV_MODERATION":
      return role === "CANDIDATE" ? { screen: "ProfileTab", params: undefined } : null;
    case "REPORT_HANDLED":
      return null;
    case "SPEED_MEETING": {
      const speedMeetingId = notification.target.speedMeetingId;
      if (speedMeetingId === null) return null;
      return role === "CANDIDATE"
        ? { screen: "SpeedMeetingDetail", params: { speedMeetingId } }
        : { screen: "RecruiterSpeedMeeting", params: { speedMeetingId } };
    }
    case "JOB_OFFER_REMOVED":
      return role === "RECRUITER" && notification.target.jobOfferId !== null
        ? { screen: "RecruiterJobDetail", params: { jobId: notification.target.jobOfferId } }
        : null;
    case "SKILL_PROPOSAL":
      return role === "CANDIDATE" ? { screen: "ProfileTab", params: undefined } : null;
    case "ANNOUNCEMENT":
      return null;
    case "TALENT_DIGEST":
      // Fil des talents, classé par meilleure correspondance (D-069).
      return role === "RECRUITER" ? { screen: "TalentsTab", params: undefined } : null;
  }
}

/** Données d'un push (§9.2) → notification minimale pour choisir l'écran à ouvrir. */
export function pushTarget(
  data: Record<string, unknown> | undefined,
  role: "CANDIDATE" | "RECRUITER",
): NotificationTarget | null {
  if (data === undefined || !isOneOf(NOTIFICATION_TYPES, data["type"])) return null;
  const text = (value: unknown) => (isText(value) && value !== "" ? value : null);
  return notificationTarget(
    {
      type: data["type"],
      target: {
        conversationId: text(data["conversationId"]),
        applicationId: text(data["applicationId"]),
        invitationId: text(data["invitationId"]),
        videoCvId: text(data["videoCvId"]),
        reportId: text(data["reportId"]),
        speedMeetingId: text(data["speedMeetingId"]),
        jobOfferId: null,
      },
    },
    role,
  );
}
