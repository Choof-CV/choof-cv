import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { Page } from "../jobs/types.ts";
import {
  isConversationResponse,
  isConversationsPage,
  isMessageResponse,
  isMessagesPage,
  isOpenedResponse,
  isReportResponse,
} from "./responses.ts";
import type { Conversation, Message, OpenInput, Report, ReportInput } from "./types.ts";

/** Ajoute la pièce jointe (champ `file`) : fichier de l'appareil dans l'application, Blob dans les tests Node. */
export type AppendAttachment = (form: FormData, file: PickedFile) => void;

/** Délai d'envoi d'une pièce jointe (5 Mo au plus) sur un réseau mobile moyen. */
export const ATTACHMENT_UPLOAD_TIMEOUT_MS = 120_000;

function query(params: Record<string, string | number | boolean | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/**
 * Messagerie de l'espace du compte connecté (`candidate` ou `recruiter`, Lot 3.J). Aucun identifiant de compte,
 * d'entreprise ou de destinataire n'est envoyé : l'API retient la partie de la session et vérifie la relation
 * (candidature, invitation). Chaque réponse réussie est contrôlée (forme inattendue → erreur `parse`).
 */
export function createMessagingApi(
  client: ApiClient,
  space: "candidate" | "recruiter",
  appendAttachment: AppendAttachment,
) {
  const base = `/v1/${space}/conversations`;
  const id = (value: string) => encodeURIComponent(value);
  const one = async (pending: Promise<ApiResult<unknown>>) =>
    expectShape(await pending, isConversationResponse);

  return {
    list: async (
      token: string,
      options: { archived?: boolean; cursor?: string | null } = {},
    ): Promise<ApiResult<Page<Conversation>>> =>
      expectShape(
        await client.get(
          `${base}${query({
            archived: options.archived === true ? true : undefined,
            cursor: options.cursor ?? undefined,
            limit: PAGE_SIZE,
          })}`,
          { token },
        ),
        isConversationsPage,
      ),
    get: (
      token: string,
      conversationId: string,
    ): Promise<ApiResult<{ conversation: Conversation }>> =>
      one(client.get(`${base}/${id(conversationId)}`, { token })),
    /** Ouvre la conversation de la relation, ou retrouve celle qui existe (`created: false`). */
    open: async (
      token: string,
      input: OpenInput,
    ): Promise<ApiResult<{ conversation: Conversation; created: boolean }>> =>
      expectShape(await client.post(base, input, { token }), isOpenedResponse),
    messages: async (
      token: string,
      conversationId: string,
      cursor?: string | null,
    ): Promise<ApiResult<Page<Message>>> =>
      expectShape(
        await client.get(
          `${base}/${id(conversationId)}/messages${query({ cursor: cursor ?? undefined, limit: PAGE_SIZE })}`,
          { token },
        ),
        isMessagesPage,
      ),
    send: async (
      token: string,
      conversationId: string,
      body: string,
    ): Promise<ApiResult<{ message: Message }>> =>
      expectShape(
        await client.post(`${base}/${id(conversationId)}/messages`, { body }, { token }),
        isMessageResponse,
      ),
    sendAttachment: async (
      token: string,
      conversationId: string,
      file: PickedFile,
    ): Promise<ApiResult<{ message: Message }>> => {
      const form = new FormData();
      appendAttachment(form, file);
      return expectShape(
        await client.upload(`${base}/${id(conversationId)}/attachments`, form, {
          token,
          method: "POST",
          timeoutMs: ATTACHMENT_UPLOAD_TIMEOUT_MS,
        }),
        isMessageResponse,
      );
    },
    /** Adresse de lecture authentifiée d'une pièce jointe (participants uniquement). */
    attachmentUrl: (conversationId: string, messageId: string) =>
      client.baseUrl === undefined
        ? null
        : `${client.baseUrl}${base}/${id(conversationId)}/messages/${id(messageId)}/attachment`,
    read: (token: string, conversationId: string) =>
      one(client.post(`${base}/${id(conversationId)}/read`, undefined, { token })),
    archive: (token: string, conversationId: string, archived: boolean) =>
      one(
        client.post(
          `${base}/${id(conversationId)}/${archived ? "archive" : "unarchive"}`,
          undefined,
          { token },
        ),
      ),
    block: (token: string, conversationId: string) =>
      one(client.post(`${base}/${id(conversationId)}/block`, undefined, { token })),
    unblock: (token: string, conversationId: string) =>
      one(client.delete(`${base}/${id(conversationId)}/block`, { token })),
    report: async (token: string, input: ReportInput): Promise<ApiResult<{ report: Report }>> =>
      expectShape(await client.post(`/v1/${space}/reports`, input, { token }), isReportResponse),
  };
}

export type MessagingApi = ReturnType<typeof createMessagingApi>;
