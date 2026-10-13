import type { ApiClient } from "../api/client.ts";
import { expectShape, isListOf, isRecord } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";

/**
 * Équipe de l'entreprise et partage de profils (CDC §7.2 « partager dans l'équipe ») : le représentant invite des
 * collègues par e-mail ; tout membre partage un profil avec un collègue, avec un mot.
 */
export interface TeamMember {
  userId: string;
  firstName: string | null;
  lastName: string | null;
  jobTitle: string | null;
  isRepresentative: boolean;
  isMe: boolean;
}

export interface Team {
  members: TeamMember[];
  invitations: { id: string; email: string; status: string; createdAt: string }[];
  canManage: boolean;
}

export interface ReceivedInvitation {
  id: string;
  company: { id: string; name: string };
  createdAt: string;
}

export interface TeamShare {
  id: string;
  videoCvId: string;
  candidate: { firstName: string; lastName: string; headline: string | null };
  from: string;
  to: string;
  note: string | null;
  createdAt: string;
  read: boolean;
}

const isText = (value: unknown): value is string => typeof value === "string";
const isNullableText = (value: unknown): value is string | null => value === null || isText(value);

export function isTeam(value: unknown): value is Team {
  return (
    isRecord(value) &&
    typeof value["canManage"] === "boolean" &&
    isListOf(
      value["members"],
      (m): m is TeamMember =>
        isRecord(m) &&
        isText(m["userId"]) &&
        isNullableText(m["firstName"]) &&
        isNullableText(m["lastName"]) &&
        isNullableText(m["jobTitle"]) &&
        typeof m["isRepresentative"] === "boolean" &&
        typeof m["isMe"] === "boolean",
    ) &&
    isListOf(
      value["invitations"],
      (i): i is Team["invitations"][number] =>
        isRecord(i) && isText(i["id"]) && isText(i["email"]) && isText(i["createdAt"]),
    )
  );
}

export function isTeamShare(value: unknown): value is TeamShare {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isText(value["videoCvId"]) &&
    isRecord(value["candidate"]) &&
    isText(value["candidate"]["firstName"]) &&
    isText(value["candidate"]["lastName"]) &&
    isText(value["from"]) &&
    isText(value["to"]) &&
    isNullableText(value["note"]) &&
    isText(value["createdAt"]) &&
    typeof value["read"] === "boolean"
  );
}

const isReceived = (value: unknown): value is ReceivedInvitation =>
  isRecord(value) &&
  isText(value["id"]) &&
  isRecord(value["company"]) &&
  isText(value["company"]["id"]) &&
  isText(value["company"]["name"]) &&
  isText(value["createdAt"]);

/** Nom affiché d'un membre (prénom et nom, sinon « Recruteur »). */
export function memberName(member: Pick<TeamMember, "firstName" | "lastName">): string {
  const name = `${member.firstName ?? ""} ${member.lastName ?? ""}`.trim();
  return name === "" ? "Recruteur" : name;
}

export function createTeamApi(client: ApiClient) {
  const base = "/v1/recruiter/team";
  const id = (value: string) => encodeURIComponent(value);
  const team = async (pending: Promise<ApiResult<unknown>>): Promise<ApiResult<Team>> => {
    const result = expectShape(
      await pending,
      (v): v is { team: Team } => isRecord(v) && isTeam(v["team"]),
    );
    return result.ok ? { ...result, data: result.data.team } : result;
  };
  const shares = async (pending: Promise<ApiResult<unknown>>): Promise<ApiResult<TeamShare[]>> => {
    const result = expectShape(
      await pending,
      (v): v is { items: TeamShare[] } => isRecord(v) && isListOf(v["items"], isTeamShare),
    );
    return result.ok ? { ...result, data: result.data.items } : result;
  };
  return {
    get: (token: string) => team(client.get(base, { token })),
    invite: (token: string, email: string) =>
      team(client.post(`${base}/invitations`, { email }, { token })),
    revoke: (token: string, invitationId: string) =>
      team(client.post(`${base}/invitations/${id(invitationId)}/revoke`, undefined, { token })),
    removeMember: (token: string, userId: string) =>
      team(client.post(`${base}/members/${id(userId)}/remove`, undefined, { token })),
    received: async (token: string): Promise<ApiResult<ReceivedInvitation[]>> => {
      const result = expectShape(
        await client.get(`${base}/invitations/received`, { token }),
        (v): v is { items: ReceivedInvitation[] } =>
          isRecord(v) && isListOf(v["items"], isReceived),
      );
      return result.ok ? { ...result, data: result.data.items } : result;
    },
    accept: (
      token: string,
      invitationId: string,
      person: { firstName: string; lastName: string; jobTitle: string },
    ) => client.post(`${base}/invitations/${id(invitationId)}/accept`, person, { token }),
    decline: (token: string, invitationId: string) =>
      client.post(`${base}/invitations/${id(invitationId)}/decline`, undefined, { token }),
    shares: (token: string, box: "received" | "sent") =>
      shares(client.get(`${base}/shares?box=${box}`, { token })),
    share: (token: string, input: { videoCvId: string; toUserId: string; note: string | null }) =>
      shares(client.post(`${base}/shares`, input, { token })),
    markRead: (token: string, shareId: string) =>
      client.post(`${base}/shares/${id(shareId)}/read`, undefined, { token }),
  };
}
