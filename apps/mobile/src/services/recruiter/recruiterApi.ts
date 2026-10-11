import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { ApplicationStatus, Page } from "../jobs/types.ts";
import type {
  Company,
  CompanyInput,
  JobOfferInput,
  JobOfferStatus,
  JobTransition,
  ReceivedApplication,
  ReceivedApplicationDetail,
  RecruiterJob,
  RecruiterStatus,
} from "./types.ts";
import {
  isCompanyResponse,
  isReceivedApplicationResponse,
  isReceivedApplicationsPage,
  isRecruiterJobResponse,
  isRecruiterJobsPage,
  isSavedCompanyResponse,
} from "./responses.ts";

/** Ajoute le fichier (champ `file`) : pièce lue sur l'appareil dans l'application, Blob dans les tests Node. */
export type AppendFile = (form: FormData, file: PickedFile) => void;

/** Chaîne de requête des seuls paramètres renseignés (valeurs encodées). */
function query(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/**
 * Espace recruteur (session obligatoire, rôle RECRUTEUR) : entreprise, offres, candidatures reçues. Aucun
 * identifiant d'entreprise ni de recruteur n'est envoyé : l'API retient l'entreprise du compte de la session.
 */
export function createRecruiterApi(client: ApiClient, appendFile: AppendFile) {
  const id = (value: string) => encodeURIComponent(value);
  const base = "/v1/recruiter";
  const url = (path: string) =>
    client.baseUrl === undefined ? null : `${client.baseUrl}${base}/${path}`;
  const page = (filters: { status?: string; cursor?: string | null }) =>
    query({ status: filters.status, cursor: filters.cursor ?? undefined, limit: PAGE_SIZE });

  const job = async (pending: Promise<ApiResult<unknown>>) =>
    expectShape(await pending, isRecruiterJobResponse);
  const received = async (pending: Promise<ApiResult<unknown>>) =>
    expectShape(await pending, isReceivedApplicationResponse);

  return {
    // Entreprise : réponses contrôlées (forme ou statut de vérification inattendu → erreur `parse`).
    company: async (token: string): Promise<ApiResult<{ company: Company | null }>> =>
      expectShape(await client.get(`${base}/company`, { token }), isCompanyResponse),
    createCompany: async (
      token: string,
      input: CompanyInput,
    ): Promise<ApiResult<{ company: Company }>> =>
      expectShape(await client.post(`${base}/company`, input, { token }), isSavedCompanyResponse),
    updateCompany: async (
      token: string,
      input: CompanyInput,
    ): Promise<ApiResult<{ company: Company }>> =>
      expectShape(await client.put(`${base}/company`, input, { token }), isSavedCompanyResponse),
    uploadLogo: async (
      token: string,
      file: PickedFile,
    ): Promise<ApiResult<{ company: Company }>> => {
      const form = new FormData();
      appendFile(form, file);
      return expectShape(
        await client.upload(`${base}/company/logo`, form, { token, timeoutMs: 120_000 }),
        isSavedCompanyResponse,
      );
    },
    removeLogo: (token: string): Promise<ApiResult<undefined>> =>
      client.delete(`${base}/company/logo`, { token }),
    /** Logo (lecture authentifiée), versionné par la date de mise à jour. */
    logoUrl: (company: Company) => {
      const address = url("company/logo");
      return company.logo === null || address === null
        ? null
        : `${address}?v=${encodeURIComponent(company.logo.updatedAt)}`;
    },

    // Offres et candidatures : réponses contrôlées (statut ou transition inattendus → erreur `parse`).
    jobs: async (
      token: string,
      filters: { status?: JobOfferStatus; cursor?: string | null } = {},
    ): Promise<ApiResult<Page<RecruiterJob>>> =>
      expectShape(await client.get(`${base}/jobs${page(filters)}`, { token }), isRecruiterJobsPage),
    job: (token: string, jobId: string): Promise<ApiResult<{ job: RecruiterJob }>> =>
      job(client.get(`${base}/jobs/${id(jobId)}`, { token })),
    createJob: (token: string, input: JobOfferInput): Promise<ApiResult<{ job: RecruiterJob }>> =>
      job(client.post(`${base}/jobs`, input, { token })),
    updateJob: (
      token: string,
      jobId: string,
      input: JobOfferInput,
    ): Promise<ApiResult<{ job: RecruiterJob }>> =>
      job(client.put(`${base}/jobs/${id(jobId)}`, input, { token })),
    transition: (
      token: string,
      jobId: string,
      transition: JobTransition,
    ): Promise<ApiResult<{ job: RecruiterJob }>> =>
      job(client.post(`${base}/jobs/${id(jobId)}/${transition}`, undefined, { token })),
    duplicate: (token: string, jobId: string): Promise<ApiResult<{ job: RecruiterJob }>> =>
      job(client.post(`${base}/jobs/${id(jobId)}/duplicate`, undefined, { token })),

    applications: async (
      token: string,
      jobId: string,
      filters: { status?: ApplicationStatus; cursor?: string | null } = {},
    ): Promise<ApiResult<Page<ReceivedApplication>>> =>
      expectShape(
        await client.get(`${base}/jobs/${id(jobId)}/applications${page(filters)}`, { token }),
        isReceivedApplicationsPage,
      ),
    /** Export CSV (téléchargement authentifié). */
    exportUrl: (jobId: string) => url(`jobs/${id(jobId)}/applications/export`),
    application: (
      token: string,
      applicationId: string,
    ): Promise<ApiResult<{ application: ReceivedApplicationDetail }>> =>
      received(client.get(`${base}/applications/${id(applicationId)}`, { token })),
    changeStatus: (
      token: string,
      applicationId: string,
      status: RecruiterStatus,
    ): Promise<ApiResult<{ application: ReceivedApplicationDetail }>> =>
      received(
        client.post(`${base}/applications/${id(applicationId)}/status`, { status }, { token }),
      ),
    addNote: (
      token: string,
      applicationId: string,
      body: string,
    ): Promise<ApiResult<{ application: ReceivedApplicationDetail }>> =>
      received(client.post(`${base}/applications/${id(applicationId)}/notes`, { body }, { token })),
    /** Fichiers envoyés par le candidat et sa photo : lecture authentifiée uniquement. */
    mediaUrl: (applicationId: string, media: "video" | "thumbnail" | "cv" | "photo") =>
      url(`applications/${id(applicationId)}/${media}`),
    /** Lecture de la vidéo envoyée : streaming adaptatif (HLS) s'il existe, sinon fichier progressif. */
    playbackUrl: (application: { id: string; video: { hasStream?: boolean } }) =>
      url(
        `applications/${id(application.id)}/video${application.video.hasStream === true ? "/stream.m3u8" : ""}`,
      ),
  };
}

export type RecruiterApi = ReturnType<typeof createRecruiterApi>;
