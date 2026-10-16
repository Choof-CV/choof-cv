import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { discoveryParams } from "../discovery/discovery.ts";
import type { DiscoveryFilters } from "../discovery/types.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { Page } from "../jobs/types.ts";
import { isMatchResponse, isRecommendationsPage, isRelevantCandidatesPage } from "./responses.ts";
import type { Match, Recommendation, RelevantCandidate } from "./types.ts";

function query(params: Record<string, string | number | boolean | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/**
 * Matching (CDC §8) : recommandations et explication côté candidat, tri par pertinence et score d'une candidature
 * côté recruteur. Aucun identifiant de compte n'est envoyé : l'API retient le candidat ou l'entreprise de la
 * session. Le score affiché est TOUJOURS celui calculé par l'API, jamais recalculé par l'application.
 */
export function createMatchingApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  return {
    /** Offres recommandées, score décroissant (une offre sans aucun point commun est exclue par l'API). */
    recommendations: async (
      token: string,
      cursor?: string | null,
    ): Promise<ApiResult<Page<Recommendation>>> =>
      expectShape(
        await client.get(
          `/v1/candidate/recommendations${query({ cursor: cursor ?? undefined, limit: PAGE_SIZE })}`,
          { token },
        ),
        isRecommendationsPage,
      ),
    jobMatch: async (token: string, jobId: string): Promise<ApiResult<{ match: Match }>> =>
      expectShape(
        await client.get(`/v1/candidate/jobs/${id(jobId)}/match`, { token }),
        isMatchResponse,
      ),
    /** Candidats visibles classés pour l'offre : TOUS listés, score 0 compris ; mêmes filtres que le fil. */
    relevantCandidates: async (
      token: string,
      jobId: string,
      filters: DiscoveryFilters,
      cursor?: string | null,
    ): Promise<ApiResult<Page<RelevantCandidate>>> =>
      expectShape(
        await client.get(
          `/v1/recruiter/jobs/${id(jobId)}/candidates${query(discoveryParams(filters, cursor))}`,
          { token },
        ),
        isRelevantCandidatesPage,
      ),
    applicationMatch: async (
      token: string,
      applicationId: string,
    ): Promise<ApiResult<{ match: Match }>> =>
      expectShape(
        await client.get(`/v1/recruiter/applications/${id(applicationId)}/match`, { token }),
        isMatchResponse,
      ),
  };
}

export type MatchingApi = ReturnType<typeof createMatchingApi>;
