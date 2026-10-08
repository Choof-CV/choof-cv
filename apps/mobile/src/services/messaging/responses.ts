import { isNullableText, isNumber, isOneOf, isPageOf, isRecord, isText } from "../api/shape.ts";
import { APPLICATION_STATUSES, type Page } from "../jobs/types.ts";
import {
  ATTACHMENT_TYPES,
  CLOSED_REASONS,
  type Conversation,
  INVITATION_KINDS,
  INVITATION_STATUSES,
  type Message,
  MESSAGE_KINDS,
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  REPORT_TARGETS,
  type Report,
  SIDES,
  SYSTEM_EVENTS,
} from "./types.ts";

// Contrôle des réponses 2xx de la messagerie (apps/api/src/messaging/messaging.schemas.ts) : une réponse
// inattendue devient une erreur `parse`, jamais un message ou un envoi supposé réussi.

const nullableOneOf = <T extends string>(values: readonly T[], value: unknown) =>
  value === null || isOneOf(values, value);

export function isConversation(value: unknown): value is Conversation {
  if (!isRecord(value)) return false;
  const { job, counterpart, lastMessage } = value;
  return (
    isText(value["id"]) &&
    isRecord(job) &&
    isText(job["id"]) &&
    isText(job["title"]) &&
    isRecord(counterpart) &&
    isOneOf(SIDES, counterpart["side"]) &&
    isNullableText(counterpart["name"]) &&
    isNullableText(counterpart["headline"]) &&
    isNullableText(value["applicationId"]) &&
    nullableOneOf(APPLICATION_STATUSES, value["applicationStatus"]) &&
    isNullableText(value["invitationId"]) &&
    isOneOf(SIDES, value["openedBy"]) &&
    (lastMessage === null ||
      (isRecord(lastMessage) &&
        isOneOf(MESSAGE_KINDS, lastMessage["kind"]) &&
        typeof lastMessage["mine"] === "boolean" &&
        isNullableText(lastMessage["excerpt"]) &&
        isNullableText(lastMessage["attachmentFilename"]) &&
        nullableOneOf(SYSTEM_EVENTS, lastMessage["systemEvent"]) &&
        isText(lastMessage["createdAt"]))) &&
    isNumber(value["unreadCount"]) &&
    typeof value["archived"] === "boolean" &&
    typeof value["blockedByMe"] === "boolean" &&
    typeof value["canSend"] === "boolean" &&
    nullableOneOf(CLOSED_REASONS, value["closedReason"]) &&
    isText(value["lastActivityAt"]) &&
    isText(value["createdAt"])
  );
}

export function isMessage(value: unknown): value is Message {
  if (!isRecord(value)) return false;
  const { system, attachment } = value;
  return (
    isText(value["id"]) &&
    isOneOf(MESSAGE_KINDS, value["kind"]) &&
    nullableOneOf(SIDES, value["senderSide"]) &&
    typeof value["mine"] === "boolean" &&
    isNullableText(value["body"]) &&
    (system === null ||
      (isRecord(system) &&
        isOneOf(SYSTEM_EVENTS, system["event"]) &&
        nullableOneOf(APPLICATION_STATUSES, system["status"]) &&
        nullableOneOf(INVITATION_KINDS, system["invitationKind"]) &&
        nullableOneOf(INVITATION_STATUSES, system["invitationStatus"]))) &&
    (attachment === null ||
      (isRecord(attachment) &&
        isText(attachment["filename"]) &&
        isOneOf(ATTACHMENT_TYPES, attachment["mimeType"]) &&
        isNumber(attachment["sizeBytes"]))) &&
    isText(value["createdAt"])
  );
}

export const isConversationResponse = (value: unknown): value is { conversation: Conversation } =>
  isRecord(value) && isConversation(value["conversation"]);

export const isOpenedResponse = (
  value: unknown,
): value is { conversation: Conversation; created: boolean } =>
  isConversationResponse(value) &&
  typeof (value as Record<string, unknown>)["created"] === "boolean";

export const isMessageResponse = (value: unknown): value is { message: Message } =>
  isRecord(value) && isMessage(value["message"]);

export const isConversationsPage = (value: unknown): value is Page<Conversation> =>
  isPageOf(value, isConversation);

export const isMessagesPage = (value: unknown): value is Page<Message> =>
  isPageOf(value, isMessage);

export function isReportResponse(value: unknown): value is { report: Report } {
  if (!isRecord(value) || !isRecord(value["report"])) return false;
  const report = value["report"];
  return (
    isText(report["id"]) &&
    isOneOf(REPORT_TARGETS, report["targetType"]) &&
    isText(report["targetId"]) &&
    isOneOf(REPORT_CATEGORIES, report["category"]) &&
    isOneOf(REPORT_STATUSES, report["status"]) &&
    isText(report["createdAt"])
  );
}
