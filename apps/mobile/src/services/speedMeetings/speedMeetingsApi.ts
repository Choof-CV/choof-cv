import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { Page } from "../jobs/types.ts";
import {
  isCandidateMeetingResponse,
  isCandidateMeetingsPage,
  isConsentResponse,
  isInvitationsResult,
  isRecruiterMeetingResponse,
  isRecommendedMeetings,
  isRecruiterMeetingsPage,
  isRegistrationResponse,
  isRegistrationsPage,
} from "./responses.ts";
import type { Match } from "../matching/types.ts";
import type {
  AttendanceAction,
  CandidateAction,
  CandidateSpeedMeeting,
  MeetingTransition,
  RecruiterRegistration,
  RecruiterSpeedMeeting,
  RegistrationStatus,
  SpeedMeetingDecision,
  SpeedMeetingInput,
} from "./types.ts";

function query(params: Record<string, string | number | boolean | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/**
 * Speed Meetings (CDC §9.4) : fil, inscription en un clic, salle d'attente et consentement côté candidat ;
 * création, diffusion, alerte, invitations, déroulement, décisions et tableau de bord côté entreprise. Aucun
 * identifiant de compte n'est envoyé : l'API retient le candidat ou l'entreprise de la session.
 */
export function createSpeedMeetingsApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  const candidate = "/v1/candidate";
  const recruiter = "/v1/recruiter/speed-meetings";
  const one = async (pending: Promise<ApiResult<unknown>>) =>
    expectShape(await pending, isRecruiterMeetingResponse);
  const mine = async (pending: Promise<ApiResult<unknown>>) =>
    expectShape(await pending, isCandidateMeetingResponse);

  return {
    // Candidat.
    feed: async (
      token: string,
      options: { cursor?: string | null; mine?: boolean; companyId?: string } = {},
    ): Promise<ApiResult<Page<CandidateSpeedMeeting>>> =>
      expectShape(
        await client.get(
          `${candidate}/speed-meetings${query({
            companyId: options.companyId,
            mine: options.mine === true ? true : undefined,
            cursor: options.cursor ?? undefined,
            limit: PAGE_SIZE,
          })}`,
          { token },
        ),
        isCandidateMeetingsPage,
      ),
    detail: (
      token: string,
      meetingId: string,
    ): Promise<ApiResult<{ speedMeeting: CandidateSpeedMeeting }>> =>
      mine(client.get(`${candidate}/speed-meetings/${id(meetingId)}`, { token })),
    act: (
      token: string,
      meetingId: string,
      action: CandidateAction,
    ): Promise<ApiResult<{ speedMeeting: CandidateSpeedMeeting }>> =>
      mine(
        client.post(`${candidate}/speed-meetings/${id(meetingId)}/${action}`, undefined, { token }),
      ),
    consent: async (token: string): Promise<ApiResult<{ enabled: boolean }>> =>
      expectShape(
        await client.get(`${candidate}/speed-meeting-alerts`, { token }),
        isConsentResponse,
      ),
    /**
     * Speed Meetings recommandés au candidat : ouverts à lui, du plus compatible au moins compatible avec son CV
     * structuré, avec l'explication (score calculé par l'API, jamais par l'application).
     */
    recommended: async (
      token: string,
    ): Promise<ApiResult<{ items: { speedMeeting: CandidateSpeedMeeting; match: Match }[] }>> =>
      expectShape(
        await client.get(`${candidate}/speed-meetings/recommended`, { token }),
        isRecommendedMeetings,
      ),
    /** Speed Meetings en direct qui correspondent au profil du candidat (bouton « en direct » du fil). */
    liveCount: async (token: string): Promise<ApiResult<{ live: number }>> =>
      expectShape(
        await client.get(`${candidate}/speed-meetings/live-count`, { token }),
        (value: unknown): value is { live: number } =>
          typeof value === "object" &&
          value !== null &&
          typeof (value as { live?: unknown }).live === "number",
      ),
    setConsent: async (token: string, enabled: boolean): Promise<ApiResult<{ enabled: boolean }>> =>
      expectShape(
        await client.put(`${candidate}/speed-meeting-alerts`, { enabled }, { token }),
        isConsentResponse,
      ),

    // Entreprise.
    list: async (
      token: string,
      cursor?: string | null,
      status?: "LIVE",
    ): Promise<ApiResult<Page<RecruiterSpeedMeeting>>> =>
      expectShape(
        await client.get(
          `${recruiter}${query({ status, cursor: cursor ?? undefined, limit: PAGE_SIZE })}`,
          { token },
        ),
        isRecruiterMeetingsPage,
      ),
    get: (
      token: string,
      meetingId: string,
    ): Promise<ApiResult<{ speedMeeting: RecruiterSpeedMeeting }>> =>
      one(client.get(`${recruiter}/${id(meetingId)}`, { token })),
    create: (
      token: string,
      input: SpeedMeetingInput,
    ): Promise<ApiResult<{ speedMeeting: RecruiterSpeedMeeting }>> =>
      one(client.post(recruiter, input, { token })),
    update: (
      token: string,
      meetingId: string,
      input: SpeedMeetingInput,
    ): Promise<ApiResult<{ speedMeeting: RecruiterSpeedMeeting }>> =>
      one(client.put(`${recruiter}/${id(meetingId)}`, input, { token })),
    transition: (
      token: string,
      meetingId: string,
      transition: MeetingTransition,
    ): Promise<ApiResult<{ speedMeeting: RecruiterSpeedMeeting }>> =>
      one(client.post(`${recruiter}/${id(meetingId)}/${transition}`, undefined, { token })),
    cancel: (
      token: string,
      meetingId: string,
      reason: string,
    ): Promise<ApiResult<{ speedMeeting: RecruiterSpeedMeeting }>> =>
      one(client.post(`${recruiter}/${id(meetingId)}/cancel`, { reason }, { token })),
    invite: async (
      token: string,
      meetingId: string,
      videoCvIds: string[],
    ): Promise<ApiResult<{ invited: number; skipped: { videoCvId: string; reason: string }[] }>> =>
      expectShape(
        await client.post(`${recruiter}/${id(meetingId)}/invitations`, { videoCvIds }, { token }),
        isInvitationsResult,
      ),
    /** Inscriptions paginées : ordre de passage, liste d'attente, invitations, autres. */
    registrations: async (
      token: string,
      meetingId: string,
      options: { cursor?: string | null; status?: RegistrationStatus } = {},
    ): Promise<ApiResult<Page<RecruiterRegistration>>> =>
      expectShape(
        await client.get(
          `${recruiter}/${id(meetingId)}/registrations${query({
            status: options.status,
            cursor: options.cursor ?? undefined,
            limit: PAGE_SIZE,
          })}`,
          { token },
        ),
        isRegistrationsPage,
      ),
    attendance: async (
      token: string,
      meetingId: string,
      registrationId: string,
      action: AttendanceAction,
    ): Promise<ApiResult<{ registration: RecruiterRegistration }>> =>
      expectShape(
        await client.post(
          `${recruiter}/${id(meetingId)}/registrations/${id(registrationId)}/${action}`,
          undefined,
          { token },
        ),
        isRegistrationResponse,
      ),
    decide: async (
      token: string,
      meetingId: string,
      registrationId: string,
      decision: SpeedMeetingDecision,
    ): Promise<ApiResult<{ registration: RecruiterRegistration }>> =>
      expectShape(
        await client.put(
          `${recruiter}/${id(meetingId)}/registrations/${id(registrationId)}/decision`,
          { decision },
          { token },
        ),
        isRegistrationResponse,
      ),
  };
}

export type SpeedMeetingsApi = ReturnType<typeof createSpeedMeetingsApi>;
