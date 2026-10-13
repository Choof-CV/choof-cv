import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { isSubtitles, type Subtitles } from "../videoCv/subtitles.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { Page } from "../jobs/types.ts";
import { discoveryParams } from "./discovery.ts";
import {
  isCandidateDetailResponse,
  isDiscoveryPage,
  isFavoriteAdded,
  isDismissalsPage,
  isFavoritesPage,
} from "./responses.ts";
import type {
  CandidateFavorite,
  DismissedCandidate,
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
 * publié ; aucun identifiant de compte, d'entreprise ou de recruteur n'est envoyé. La visibilité est décidée par
 * l'API (profils visibles, ou visibles après candidature à l'entreprise) ; chaque réponse réussie est contrôlée.
 */
export function createDiscoveryApi(client: ApiClient) {
  const base = "/v1/recruiter";
  const id = (value: string) => encodeURIComponent(value);
  return {
    search: async (
      token: string,
      filters: DiscoveryFilters,
      cursor?: string | null,
    ): Promise<ApiResult<Page<DiscoveryCandidate>>> =>
      expectShape(
        await client.get(`${base}/candidates${query(discoveryParams(filters, cursor))}`, { token }),
        isDiscoveryPage,
      ),
    detail: async (
      token: string,
      videoCvId: string,
    ): Promise<ApiResult<{ candidate: DiscoveryCandidateDetail }>> =>
      expectShape(
        await client.get(`${base}/candidates/${id(videoCvId)}`, { token }),
        isCandidateDetailResponse,
      ),
    /** Sous-titres du CV vidéo (§6.3) ; `null` sans sous-titres. */
    subtitles: async (
      token: string,
      videoCvId: string,
    ): Promise<ApiResult<{ subtitles: Subtitles | null }>> =>
      expectShape(
        await client.get(`${base}/candidates/${id(videoCvId)}/subtitles`, { token }),
        (value: unknown): value is { subtitles: Subtitles | null } =>
          typeof value === "object" &&
          value !== null &&
          ((value as { subtitles?: unknown }).subtitles === null ||
            isSubtitles((value as { subtitles?: unknown }).subtitles)),
      ),
    addFavorite: async (
      token: string,
      videoCvId: string,
    ): Promise<ApiResult<{ favorite: { videoCvId: string; createdAt: string } }>> =>
      expectShape(
        await client.post(`${base}/candidates/${id(videoCvId)}/favorite`, undefined, { token }),
        isFavoriteAdded,
      ),
    removeFavorite: (token: string, videoCvId: string): Promise<ApiResult<undefined>> =>
      client.delete(`${base}/candidates/${id(videoCvId)}/favorite`, { token }),
    /** « Ignorer » (§7.2, Lot 10) : le candidat sort du fil du recruteur ; rétablissable. */
    dismiss: (token: string, videoCvId: string): Promise<ApiResult<undefined>> =>
      client.post(`${base}/candidates/${id(videoCvId)}/dismiss`, undefined, { token }),
    undismiss: (token: string, videoCvId: string): Promise<ApiResult<undefined>> =>
      client.delete(`${base}/candidates/${id(videoCvId)}/dismiss`, { token }),
    /** Vue d'un CV vidéo dans le fil (anti-répétition côté API, O-051). */
    recordView: (token: string, videoCvId: string): Promise<ApiResult<undefined>> =>
      client.post(`${base}/candidates/${id(videoCvId)}/view`, undefined, { token }),
    favorites: async (
      token: string,
      cursor?: string | null,
    ): Promise<ApiResult<Page<CandidateFavorite>>> =>
      expectShape(
        await client.get(
          `${base}/candidate-favorites${query({ cursor: cursor ?? undefined, limit: PAGE_SIZE })}`,
          { token },
        ),
        isFavoritesPage,
      ),
    dismissals: async (
      token: string,
      cursor?: string | null,
    ): Promise<ApiResult<Page<DismissedCandidate>>> =>
      expectShape(
        await client.get(
          `${base}/candidate-dismissals${query({ cursor: cursor ?? undefined, limit: PAGE_SIZE })}`,
          { token },
        ),
        isDismissalsPage,
      ),
    /** Fichiers du CV vidéo publié et photo : lecture authentifiée uniquement. */
    mediaUrl: (videoCvId: string, media: "video" | "thumbnail" | "photo") =>
      client.baseUrl === undefined
        ? null
        : `${client.baseUrl}${base}/candidates/${id(videoCvId)}/${media}`,
    /** Lecture de la vidéo : streaming adaptatif (HLS) s'il existe, sinon fichier progressif. */
    playbackUrl: (candidate: { id: string; video: { hasStream?: boolean } }) =>
      client.baseUrl === undefined
        ? null
        : `${client.baseUrl}${base}/candidates/${id(candidate.id)}/video${
            candidate.video.hasStream === true ? "/stream.m3u8" : ""
          }`,
  };
}

export type DiscoveryApi = ReturnType<typeof createDiscoveryApi>;
