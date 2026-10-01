import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { Page } from "../jobs/types.ts";
import { discoveryParams } from "./discovery.ts";
import type {
  CandidateFavorite,
  DiscoveryCandidate,
  DiscoveryCandidateDetail,
  DiscoveryFilters,
} from "./types.ts";

function query(params: Record<string, string | number | boolean | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/**
 * Fil de découverte des candidats (session RECRUTEUR). Le candidat est désigné par l'identifiant de son CV vidéo
 * publié ; aucun identifiant de compte, d'entreprise ou de recruteur n'est envoyé.
 */
export function createDiscoveryApi(client: ApiClient) {
  const base = "/v1/recruiter";
  const id = (value: string) => encodeURIComponent(value);
  return {
    search: (
      token: string,
      filters: DiscoveryFilters,
      cursor?: string | null,
    ): Promise<ApiResult<Page<DiscoveryCandidate>>> =>
      client.get(`${base}/candidates${query(discoveryParams(filters, cursor))}`, { token }),
    detail: (
      token: string,
      videoCvId: string,
    ): Promise<ApiResult<{ candidate: DiscoveryCandidateDetail }>> =>
      client.get(`${base}/candidates/${id(videoCvId)}`, { token }),
    addFavorite: (
      token: string,
      videoCvId: string,
    ): Promise<ApiResult<{ favorite: { videoCvId: string; createdAt: string } }>> =>
      client.post(`${base}/candidates/${id(videoCvId)}/favorite`, undefined, { token }),
    removeFavorite: (token: string, videoCvId: string): Promise<ApiResult<undefined>> =>
      client.delete(`${base}/candidates/${id(videoCvId)}/favorite`, { token }),
    favorites: (
      token: string,
      cursor?: string | null,
    ): Promise<ApiResult<Page<CandidateFavorite>>> =>
      client.get(
        `${base}/candidate-favorites${query({ cursor: cursor ?? undefined, limit: PAGE_SIZE })}`,
        {
          token,
        },
      ),
    /** Fichiers du CV vidéo publié et photo : lecture authentifiée uniquement. */
    mediaUrl: (videoCvId: string, media: "video" | "thumbnail" | "photo") =>
      client.baseUrl === undefined
        ? null
        : `${client.baseUrl}${base}/candidates/${id(videoCvId)}/${media}`,
  };
}

export type DiscoveryApi = ReturnType<typeof createDiscoveryApi>;
