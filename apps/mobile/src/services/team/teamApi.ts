import { apiClient } from "../api/index.ts";
import type { ApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import {
  expectShape,
  isRecord,
  isText,
  isNullableText,
  isOneOf,
  isListOf,
  isPageOf,
} from "../api/shape.ts";
import type { DiscoveryCandidate } from "../discovery/types.ts";
import { isDiscoveryCandidate } from "../discovery/responses.ts";
import { describeRecruiterError } from "../recruiter/recruiter.ts";

export type TeamRole = "OWNER" | "MEMBER";
export interface TeamInvitation {
  id: string;
  companyName: string;
  email: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "REVOKED" | "EXPIRED";
  createdAt: string;
  expiresAt: string;
  delivery: "SENT" | "PENDING";
}
export interface TeamOverview {
  team: {
    companyName: string;
    role: TeamRole;
    members: { userId: string; name: string; role: TeamRole }[];
    invitations: TeamInvitation[];
  } | null;
  received: TeamInvitation[];
}
export interface TeamShare {
  id: string;
  candidate: DiscoveryCandidate;
  note: string | null;
  sharedBy: string;
  sharedAt: string;
  canRemove: boolean;
}
const role = (v: unknown): v is TeamRole => isOneOf(["OWNER", "MEMBER"] as const, v);
export const isTeamInvitation = (v: unknown): v is TeamInvitation =>
  isRecord(v) &&
  isText(v.id) &&
  isText(v.companyName) &&
  isText(v.email) &&
  isOneOf(["PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"] as const, v.status) &&
  isText(v.createdAt) &&
  isText(v.expiresAt) &&
  isOneOf(["SENT", "PENDING"] as const, v.delivery);
export const isTeamOverview = (v: unknown): v is TeamOverview =>
  isRecord(v) &&
  isListOf(v.received, isTeamInvitation) &&
  (v.team === null ||
    (isRecord(v.team) &&
      isText(v.team.companyName) &&
      role(v.team.role) &&
      isListOf(v.team.invitations, isTeamInvitation) &&
      isListOf(
        v.team.members,
        (m): m is { userId: string; name: string; role: TeamRole } =>
          isRecord(m) && isText(m.userId) && isText(m.name) && role(m.role),
      )));
export const isTeamShare = (v: unknown): v is TeamShare =>
  isRecord(v) &&
  isText(v.id) &&
  isDiscoveryCandidate(v.candidate) &&
  isNullableText(v.note) &&
  isText(v.sharedBy) &&
  isText(v.sharedAt) &&
  typeof v.canRemove === "boolean";
const one = (v: unknown): v is { invitation: TeamInvitation } =>
  isRecord(v) && isTeamInvitation(v.invitation);
export function createTeamApi(client: ApiClient) {
  const base = "/v1/recruiter";
  const id = encodeURIComponent;
  return {
    overview: async (token: string) =>
      expectShape(await client.get(base + "/team", { token }), isTeamOverview),
    invite: async (token: string, email: string, language: "fr" | "ar") =>
      expectShape(
        await client.post(
          base + "/team/invitations",
          { email: email.trim().toLowerCase(), language },
          { token },
        ),
        one,
      ),
    accept: async (token: string, invitationId: string) =>
      expectShape(
        await client.post(base + "/team/invitations/" + id(invitationId) + "/accept", undefined, {
          token,
        }),
        one,
      ),
    decline: async (token: string, invitationId: string) =>
      expectShape(
        await client.post(base + "/team/invitations/" + id(invitationId) + "/decline", undefined, {
          token,
        }),
        one,
      ),
    resend: async (token: string, invitationId: string) =>
      expectShape(
        await client.post(base + "/team/invitations/" + id(invitationId) + "/resend", undefined, {
          token,
        }),
        one,
      ),
    revoke: (token: string, invitationId: string) =>
      client.delete(base + "/team/invitations/" + id(invitationId), { token }),
    share: async (token: string, videoCvId: string, note: string) =>
      expectShape(
        await client.post(
          base + "/candidates/" + id(videoCvId) + "/share",
          { note: note.trim() || null },
          { token },
        ),
        (v): v is { shared: true } => isRecord(v) && v.shared === true,
      ),
    shares: async (token: string, cursor: string | null) =>
      expectShape(
        await client.get(base + "/team/shares?limit=20" + (cursor ? "&cursor=" + id(cursor) : ""), {
          token,
        }),
        (v): v is { items: TeamShare[]; nextCursor: string | null } => isPageOf(v, isTeamShare),
      ),
    unshare: (token: string, shareId: string) =>
      client.delete(base + "/team/shares/" + id(shareId), { token }),
  };
}
export type TeamErrorKey =
  | ReturnType<typeof describeRecruiterError>["key"]
  | "team.errors.alreadyInvited"
  | "team.errors.alreadyMember"
  | "team.errors.closed"
  | "team.errors.ownerRequired"
  | "team.errors.retryLater"
  | "team.errors.delivery";
export function describeTeamError(error: ApiError): { key: TeamErrorKey; sessionExpired: boolean } {
  if (error.kind === "http") {
    const codes = error.problem?.errors?.map((e) => e.code) ?? [];
    const map = {
      already_invited: "team.errors.alreadyInvited",
      already_member: "team.errors.alreadyMember",
      closed: "team.errors.closed",
      owner_required: "team.errors.ownerRequired",
      retry_later: "team.errors.retryLater",
    } as const;
    for (const [code, key] of Object.entries(map))
      if (codes.includes(code)) return { key, sessionExpired: false };
  }
  return describeRecruiterError(error);
}
export const teamApi = createTeamApi(apiClient);
