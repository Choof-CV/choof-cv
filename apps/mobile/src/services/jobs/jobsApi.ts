import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import {
  isApplicationDetailResponse,
  isApplicationsPage,
  isFavoritesPage,
  isJobDetailResponse,
  isJobFavoriteAdded,
  isJobsPage,
} from "./responses.ts";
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
 * d'URL désignent une offre ou une candidature, jamais un candidat. Chaque réponse réussie est contrôlée
 * (forme ou statut inattendu → erreur `parse`) : une candidature n'est confirmée que si l'API la renvoie.
 */
export function createJobsApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  const page = (cursor?: string | null) => query({ cursor: cursor ?? undefined, limit: PAGE_SIZE });
  const application = async (pending: Promise<ApiResult<unknown>>) =>
    expectShape(await pending, isApplicationDetailResponse);

  return {
    search: async (
      token: string,
      filters: JobFilters,
      cursor?: string | null,
    ): Promise<ApiResult<Page<JobSummary>>> =>
      expectShape(
        await client.get(`/v1/candidate/jobs${query(searchParams(filters, cursor))}`, { token }),
        isJobsPage,
      ),
    detail: async (token: string, jobId: string): Promise<ApiResult<{ job: JobDetail }>> =>
      expectShape(
        await client.get(`/v1/candidate/jobs/${id(jobId)}`, { token }),
        isJobDetailResponse,
      ),

    favorites: async (token: string, cursor?: string | null): Promise<ApiResult<Page<Favorite>>> =>
      expectShape(
        await client.get(`/v1/candidate/favorites${page(cursor)}`, { token }),
        isFavoritesPage,
      ),
    addFavorite: async (
      token: string,
      jobId: string,
    ): Promise<ApiResult<{ favorite: { jobOfferId: string; createdAt: string } }>> =>
      expectShape(
        await client.post(`/v1/candidate/favorites/${id(jobId)}`, undefined, { token }),
        isJobFavoriteAdded,
      ),
    removeFavorite: (token: string, jobId: string): Promise<ApiResult<undefined>> =>
      client.delete(`/v1/candidate/favorites/${id(jobId)}`, { token }),

    applications: async (
      token: string,
      cursor?: string | null,
    ): Promise<ApiResult<Page<Application>>> =>
      expectShape(
        await client.get(`/v1/candidate/applications${page(cursor)}`, { token }),
        isApplicationsPage,
      ),
    application: (
      token: string,
      applicationId: string,
    ): Promise<ApiResult<{ application: ApplicationDetail }>> =>
      application(client.get(`/v1/candidate/applications/${id(applicationId)}`, { token })),
    apply: (
      token: string,
      input: ApplicationInput,
    ): Promise<ApiResult<{ application: ApplicationDetail }>> =>
      application(client.post("/v1/candidate/applications", input, { token })),
    withdraw: (
      token: string,
      applicationId: string,
    ): Promise<ApiResult<{ application: ApplicationDetail }>> =>
      application(
        client.post(`/v1/candidate/applications/${id(applicationId)}/withdraw`, undefined, {
          token,
        }),
      ),
  };
}

export type JobsApi = ReturnType<typeof createJobsApi>;
