import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { Page } from "../jobs/types.ts";
import type {
  ApplyInvitationInput,
  CandidateInvitation,
  InterviewInvitationInput,
  RecruiterInvitation,
} from "./types.ts";

function query(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/**
 * Invitations (Lot 3.I). Aucun identifiant de compte, d'entreprise ou de recruteur n'est envoyé : l'API retient
 * l'entreprise du recruteur ou le candidat de la session. Le candidat invité est désigné par son CV vidéo publié.
 */
export function createInvitationsApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  const candidate = "/v1/candidate/invitations";
  const recruiter = "/v1/recruiter";
  type CandidateOne = ApiResult<{ invitation: CandidateInvitation }>;
  type RecruiterOne = ApiResult<{ invitation: RecruiterInvitation }>;

  return {
    // Candidat.
    list: (token: string, cursor?: string | null): Promise<ApiResult<Page<CandidateInvitation>>> =>
      client.get(`${candidate}${query({ cursor: cursor ?? undefined, limit: PAGE_SIZE })}`, {
        token,
      }),
    get: (token: string, invitationId: string): Promise<CandidateOne> =>
      client.get(`${candidate}/${id(invitationId)}`, { token }),
    accept: (token: string, invitationId: string): Promise<CandidateOne> =>
      client.post(`${candidate}/${id(invitationId)}/accept`, undefined, { token }),
    decline: (token: string, invitationId: string): Promise<CandidateOne> =>
      client.post(`${candidate}/${id(invitationId)}/decline`, undefined, { token }),
    answer: (token: string, invitationId: string, answer: string): Promise<CandidateOne> =>
      client.post(`${candidate}/${id(invitationId)}/answer`, { answer }, { token }),

    // Recruteur.
    sent: (
      token: string,
      filters: { applicationId?: string; cursor?: string | null } = {},
    ): Promise<ApiResult<Page<RecruiterInvitation>>> =>
      client.get(
        `${recruiter}/invitations${query({
          applicationId: filters.applicationId,
          cursor: filters.cursor ?? undefined,
          limit: PAGE_SIZE,
        })}`,
        { token },
      ),
    cancel: (token: string, invitationId: string): Promise<RecruiterOne> =>
      client.post(`${recruiter}/invitations/${id(invitationId)}/cancel`, undefined, { token }),
    inviteToApply: (token: string, input: ApplyInvitationInput): Promise<RecruiterOne> =>
      client.post(`${recruiter}/invitations`, input, { token }),
    inviteToInterview: (
      token: string,
      applicationId: string,
      input: InterviewInvitationInput,
    ): Promise<RecruiterOne> =>
      client.post(`${recruiter}/applications/${id(applicationId)}/interview-invitations`, input, {
        token,
      }),
    requestInfo: (token: string, applicationId: string, question: string): Promise<RecruiterOne> =>
      client.post(
        `${recruiter}/applications/${id(applicationId)}/info-requests`,
        { question },
        { token },
      ),
  };
}

export type InvitationsApi = ReturnType<typeof createInvitationsApi>;
