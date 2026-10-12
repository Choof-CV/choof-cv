import type { ApiClient } from "../api/client.ts";
import { expectShape, isRecord } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";

/**
 * Vidéo en direct (CDC §9.3 entretiens vidéo privés, §9.4 entretien du Speed Meeting ; D-064 LiveKit) : l'API
 * délivre une salle et un jeton court aux seuls participants autorisés ; l'application se connecte au serveur.
 */
export interface LiveRoom {
  id: string;
  token: string;
  url: string;
}

export interface LiveView {
  available: boolean;
  provider: string | null;
  room: LiveRoom | null;
}

/** D'où vient l'entretien : il détermine qui demande la salle et comment. */
export type LiveSource =
  | { kind: "speedMeeting"; role: "CANDIDATE"; speedMeetingId: string }
  | { kind: "speedMeeting"; role: "RECRUITER"; speedMeetingId: string; registrationId: string }
  | { kind: "interview"; role: "CANDIDATE" | "RECRUITER"; invitationId: string };

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

export function isLiveRoom(value: unknown): value is LiveRoom {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isText(value["token"]) &&
    isText(value["url"]) &&
    value["url"].startsWith("wss://")
  );
}

export function isLiveView(value: unknown): value is LiveView {
  return (
    isRecord(value) &&
    typeof value["available"] === "boolean" &&
    (value["provider"] === null || typeof value["provider"] === "string") &&
    (value["room"] === null || isLiveRoom(value["room"]))
  );
}

const isLiveResponse = (value: unknown): value is { live: LiveView } =>
  isRecord(value) && isLiveView(value["live"]);

export function createLiveApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  const live = async (pending: Promise<ApiResult<unknown>>): Promise<ApiResult<LiveView>> => {
    const result = expectShape(await pending, isLiveResponse);
    return result.ok ? { ...result, data: result.data.live } : result;
  };
  return {
    /**
     * Salle de l'entretien. Candidat d'un Speed Meeting : relue dans le détail de l'événement (« c'est votre
     * tour ») ; sinon route dédiée de l'entreprise ou de l'invitation.
     */
    room: async (token: string, source: LiveSource): Promise<ApiResult<LiveView>> => {
      if (source.kind === "interview") {
        const base = source.role === "CANDIDATE" ? "/v1/candidate" : "/v1/recruiter";
        return live(client.get(`${base}/invitations/${id(source.invitationId)}/live`, { token }));
      }
      if (source.role === "RECRUITER") {
        return live(
          client.get(
            `/v1/recruiter/speed-meetings/${id(source.speedMeetingId)}/registrations/${id(source.registrationId)}/live`,
            { token },
          ),
        );
      }
      const result = await client.get(`/v1/candidate/speed-meetings/${id(source.speedMeetingId)}`, {
        token,
      });
      if (!result.ok) return result as ApiResult<LiveView>;
      const meeting = isRecord(result.data) ? result.data["speedMeeting"] : undefined;
      const registration = isRecord(meeting) ? meeting["registration"] : undefined;
      const session = isRecord(registration) ? registration["session"] : undefined;
      const view: LiveView =
        isRecord(session) && isLiveView(session["live"])
          ? session["live"]
          : { available: false, provider: null, room: null };
      return { ...result, data: view };
    },
  };
}
