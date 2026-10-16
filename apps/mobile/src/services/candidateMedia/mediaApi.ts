import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import type { CandidateCv, PickedFile, ProfilePhoto } from "./types.ts";

/** Délai d'envoi d'un fichier (10 Mo au plus) sur un réseau mobile moyen. */
export const UPLOAD_TIMEOUT_MS = 120_000;

/**
 * Ajoute le fichier (champ `file`) au formulaire : pièce lue sur l'appareil dans l'application
 * (`services/api/nativeFilePart.ts`), Blob dans les tests Node.
 */
export type AppendFile = (form: FormData, file: PickedFile) => void;

/**
 * Photo de profil et CV PDF du candidat connecté (session obligatoire, rôle CANDIDAT). Le formulaire
 * envoyé ne contient QUE le fichier : jamais d'identifiant de candidat ou de propriétaire.
 */
export function createMediaApi(client: ApiClient, appendFile: AppendFile) {
  const base = "/v1/candidate/profile";
  const upload = <T>(path: string, token: string, file: PickedFile) => {
    const form = new FormData();
    appendFile(form, file);
    return client.upload<T>(`${base}/${path}`, form, { token, timeoutMs: UPLOAD_TIMEOUT_MS });
  };
  /** Adresse du contenu (lecture authentifiée) ; `version` évite l'image en cache après remplacement. */
  const contentUrl = (path: string, version: string) =>
    client.baseUrl === undefined
      ? null
      : `${client.baseUrl}${base}/${path}/content?v=${encodeURIComponent(version)}`;

  return {
    getPhoto: (token: string): Promise<ApiResult<{ photo: ProfilePhoto | null }>> =>
      client.get(`${base}/photo`, { token }),
    uploadPhoto: (token: string, file: PickedFile): Promise<ApiResult<{ photo: ProfilePhoto }>> =>
      upload("photo", token, file),
    removePhoto: (token: string): Promise<ApiResult<undefined>> =>
      client.delete(`${base}/photo`, { token }),
    photoUrl: (photo: ProfilePhoto) => contentUrl("photo", photo.updatedAt),

    getCv: (token: string): Promise<ApiResult<{ cv: CandidateCv | null }>> =>
      client.get(`${base}/cv`, { token }),
    uploadCv: (token: string, file: PickedFile): Promise<ApiResult<{ cv: CandidateCv }>> =>
      upload("cv", token, file),
    removeCv: (token: string): Promise<ApiResult<undefined>> =>
      client.delete(`${base}/cv`, { token }),
    cvUrl: (cv: CandidateCv) => contentUrl("cv", cv.updatedAt),
  };
}

export type MediaApi = ReturnType<typeof createMediaApi>;
