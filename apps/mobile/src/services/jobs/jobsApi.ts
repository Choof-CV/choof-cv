import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import type {
  Application,
  ApplicationDetail,
  ApplicationInput,
  Favorite,
  JobDetail,
  JobFilters,
  JobSummary,
  Page,
} from "./types.ts";

/** Taille de page demandée (l'API en accepte 50 au plus). */
export const PAGE_SIZE = 20;

/** Chaîne de requête des seuls paramètres renseignés (valeurs encodées). */
function query(params: Record<string, string | number | boolean | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/** Paramètres de recherche d'offres : mot-clé de 2 caractères au moins, critères choisis seulement. */
export function searchParams(filters: JobFilters, cursor?: string | null) {
  const q = filters.q.trim();
  return {
    q: q.length >= 2 ? q : undefined,
    occupationId: filters.occupation?.id,
    cityId: filters.city?.id,
    contractTypeId: filters.contractTypeId ?? undefined,
    maxExperienceYears: filters.maxExperienceYears ?? undefined,
    remote: filters.remoteOnly ? true : undefined,
    cursor: cursor ?? undefined,
    limit: PAGE_SIZE,
  };
}

/**
 * Offres, favoris et candidatures du candidat connecté (session obligatoire, rôle CANDIDAT). Les identifiants
 * d'URL désignent une offre ou une candidature, jamais un candidat.
 */
export function createJobsApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  const page = (cursor?: string | null) => query({ cursor: cursor ?? undefined, limit: PAGE_SIZE });

  return {
    search: (
      token: string,
      filters: JobFilters,
      cursor?: string | null,
    ): Promise<ApiResult<Page<JobSummary>>> =>
      client.get(`/v1/candidate/jobs${query(searchParams(filters, cursor))}`, { token }),
    detail: (token: string, jobId: string): Promise<ApiResult<{ job: JobDetail }>> =>
      client.get(`/v1/candidate/jobs/${id(jobId)}`, { token }),

    favorites: (token: string, cursor?: string | null): Promise<ApiResult<Page<Favorite>>> =>
      client.get(`/v1/candidate/favorites${page(cursor)}`, { token }),
    addFavorite: (
      token: string,
      jobId: string,
    ): Promise<ApiResult<{ favorite: { jobOfferId: string; createdAt: string } }>> =>
      client.post(`/v1/candidate/favorites/${id(jobId)}`, undefined, { token }),
    removeFavorite: (token: string, jobId: string): Promise<ApiResult<undefined>> =>
      client.delete(`/v1/candidate/favorites/${id(jobId)}`, { token }),

    applications: (token: string, cursor?: string | null): Promise<ApiResult<Page<Application>>> =>
      client.get(`/v1/candidate/applications${page(cursor)}`, { token }),
    application: (
      token: string,
      applicationId: string,
    ): Promise<ApiResult<{ application: ApplicationDetail }>> =>
      client.get(`/v1/candidate/applications/${id(applicationId)}`, { token }),
    apply: (
      token: string,
      input: ApplicationInput,
    ): Promise<ApiResult<{ application: ApplicationDetail }>> =>
      client.post("/v1/candidate/applications", input, { token }),
    withdraw: (
      token: string,
      applicationId: string,
    ): Promise<ApiResult<{ application: ApplicationDetail }>> =>
      client.post(`/v1/candidate/applications/${id(applicationId)}/withdraw`, undefined, { token }),
  };
}

export type JobsApi = ReturnType<typeof createJobsApi>;
