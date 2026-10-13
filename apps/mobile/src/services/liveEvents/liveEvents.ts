import type { ApiClient } from "../api/client.ts";
import { expectShape, isListOf, isRecord } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { isLiveView, type LiveView } from "../live/live.ts";

/**
 * Directs (CDC §9.3) : événements emploi des entreprises vérifiées (public : candidats) et pitchs des candidats
 * (public : entreprises vérifiées). Vidéo sans enregistrement ; questions écrites du public.
 */
export const LIVE_EVENT_STATUSES = ["SCHEDULED", "LIVE", "ENDED", "CANCELLED", "REMOVED"] as const;
export type LiveEventStatus = (typeof LIVE_EVENT_STATUSES)[number];
export type LiveRole = "CANDIDATE" | "RECRUITER";
export type LiveTransition = "start" | "end" | "cancel";

export interface LiveEvent {
  id: string;
  kind: "EVENT" | "PITCH";
  title: string;
  description: string | null;
  scheduledAt: string;
  status: LiveEventStatus;
  startedAt: string | null;
  endedAt: string | null;
  host: { companyId: string | null; name: string; headline: string | null };
  isHost: boolean;
  banned: boolean;
}

export interface LiveMessage {
  id: string;
  author: string;
  fromHost: boolean;
  body: string;
  createdAt: string;
  hidden: boolean;
}

const isText = (value: unknown): value is string => typeof value === "string";
const isNullableText = (value: unknown): value is string | null => value === null || isText(value);

export function isLiveEvent(value: unknown): value is LiveEvent {
  if (!isRecord(value) || !isRecord(value["host"])) return false;
  const host = value["host"];
  return (
    isText(value["id"]) &&
    (value["kind"] === "EVENT" || value["kind"] === "PITCH") &&
    isText(value["title"]) &&
    isNullableText(value["description"]) &&
    isText(value["scheduledAt"]) &&
    (LIVE_EVENT_STATUSES as readonly unknown[]).includes(value["status"]) &&
    isNullableText(value["startedAt"]) &&
    isNullableText(value["endedAt"]) &&
    isNullableText(host["companyId"]) &&
    isText(host["name"]) &&
    isNullableText(host["headline"]) &&
    typeof value["isHost"] === "boolean" &&
    typeof value["banned"] === "boolean"
  );
}

export function isLiveMessage(value: unknown): value is LiveMessage {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isText(value["author"]) &&
    typeof value["fromHost"] === "boolean" &&
    isText(value["body"]) &&
    isText(value["createdAt"]) &&
    typeof value["hidden"] === "boolean"
  );
}

const isOne = (value: unknown): value is { liveEvent: LiveEvent } =>
  isRecord(value) && isLiveEvent(value["liveEvent"]);
const isMany = (value: unknown): value is { items: LiveEvent[] } =>
  isRecord(value) && isListOf(value["items"], isLiveEvent);
const isChat = (value: unknown): value is { items: LiveMessage[] } =>
  isRecord(value) && isListOf(value["items"], isLiveMessage);
const isRoom = (value: unknown): value is { live: LiveView } =>
  isRecord(value) && isLiveView(value["live"]);

/** Date et heure saisies (heure du téléphone) → instant ISO ; `null` si invalide. */
export function scheduledInstant(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const at = new Date(`${date}T${time}:00`);
  if (Number.isNaN(at.getTime())) return null;
  // Date réelle seulement (le 2026-02-30 n'est pas reporté au mois suivant).
  const [y, m, d] = date.split("-").map(Number);
  return at.getFullYear() === y && at.getMonth() + 1 === m && at.getDate() === d
    ? at.toISOString()
    : null;
}

/** Actions du présentateur selon l'état ; démarrage possible 15 minutes avant l'heure prévue. */
export function hostActions(event: LiveEvent, now: number = Date.now()): LiveTransition[] {
  if (!event.isHost) return [];
  if (event.status === "LIVE") return ["end"];
  if (event.status !== "SCHEDULED") return [];
  return now >= Date.parse(event.scheduledAt) - 15 * 60 * 1000 ? ["start", "cancel"] : ["cancel"];
}

export function createLiveEventsApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  const base = (role: LiveRole) => (role === "CANDIDATE" ? "/v1/candidate" : "/v1/recruiter");
  // Public : événements (candidat) ou pitchs (recruteur) ; hôte : l'inverse.
  const audience = (role: LiveRole) => (role === "CANDIDATE" ? "live-events" : "live-pitches");
  const hosting = (role: LiveRole) => (role === "CANDIDATE" ? "live-pitches" : "live-events");
  const one = async (pending: Promise<ApiResult<unknown>>): Promise<ApiResult<LiveEvent>> => {
    const result = expectShape(await pending, isOne);
    return result.ok ? { ...result, data: result.data.liveEvent } : result;
  };
  const many = async (pending: Promise<ApiResult<unknown>>): Promise<ApiResult<LiveEvent[]>> => {
    const result = expectShape(await pending, isMany);
    return result.ok ? { ...result, data: result.data.items } : result;
  };
  const chat = async (pending: Promise<ApiResult<unknown>>): Promise<ApiResult<LiveMessage[]>> => {
    const result = expectShape(await pending, isChat);
    return result.ok ? { ...result, data: result.data.items } : result;
  };
  return {
    feed: (token: string, role: LiveRole) =>
      many(client.get(`${base(role)}/${audience(role)}`, { token })),
    mine: (token: string, role: LiveRole) =>
      many(client.get(`${base(role)}/${hosting(role)}`, { token })),
    create: (
      token: string,
      role: LiveRole,
      input: { title: string; description: string | null; scheduledAt: string },
    ) => one(client.post(`${base(role)}/${hosting(role)}`, input, { token })),
    get: (token: string, role: LiveRole, eventId: string) =>
      one(client.get(`${base(role)}/live/${id(eventId)}`, { token })),
    transition: (token: string, role: LiveRole, eventId: string, action: LiveTransition) =>
      one(client.post(`${base(role)}/live/${id(eventId)}/${action}`, undefined, { token })),
    room: async (token: string, role: LiveRole, eventId: string): Promise<ApiResult<LiveView>> => {
      const result = expectShape(
        await client.get(`${base(role)}/live/${id(eventId)}/room`, { token }),
        isRoom,
      );
      return result.ok ? { ...result, data: result.data.live } : result;
    },
    messages: (token: string, role: LiveRole, eventId: string) =>
      chat(client.get(`${base(role)}/live/${id(eventId)}/messages`, { token })),
    post: (token: string, role: LiveRole, eventId: string, body: string) =>
      chat(client.post(`${base(role)}/live/${id(eventId)}/messages`, { body }, { token })),
    moderate: (
      token: string,
      role: LiveRole,
      eventId: string,
      messageId: string,
      action: "hide" | "ban",
    ) =>
      client.post(
        `${base(role)}/live/${id(eventId)}/messages/${id(messageId)}/${action}`,
        undefined,
        { token },
      ),
  };
}
