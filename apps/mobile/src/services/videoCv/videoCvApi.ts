import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import {
  isVideoCvListResponse,
  isVideoCvResponse,
  isVideoCvSettingsResponse,
} from "./responses.ts";
import type { Subtitles } from "./subtitles.ts";
import type { VideoCv, VideoCvMetadataInput, VideoCvSettings } from "./types.ts";

/** Délai d'envoi d'une vidéo (100 Mo au plus) sur un réseau mobile moyen. */
export const VIDEO_UPLOAD_TIMEOUT_MS = 10 * 60_000;

/**
 * Ajoute un fichier au formulaire : pièce lue sur l'appareil dans l'application
 * (`services/api/nativeFilePart.ts`), Blob dans les tests Node.
 */
export type AppendPart = (form: FormData, field: "video" | "thumbnail", file: PickedFile) => void;

/**
 * CV vidéo du candidat connecté (session obligatoire, rôle CANDIDAT). Les formulaires ne contiennent que la
 * vidéo et sa miniature ; les identifiants d'URL désignent un CV vidéo, jamais un candidat. Chaque réponse
 * réussie est contrôlée avant usage (forme ou statut inattendu → erreur `parse`).
 */
export function createVideoCvApi(client: ApiClient, appendPart: AppendPart) {
  const base = "/v1/candidate/video-cvs";
  const id = (value: string) => encodeURIComponent(value);
  const files = (video: PickedFile, thumbnail: PickedFile) => {
    const form = new FormData();
    appendPart(form, "video", video);
    appendPart(form, "thumbnail", thumbnail);
    return form;
  };
  const upload = { timeoutMs: VIDEO_UPLOAD_TIMEOUT_MS };
  /** Adresse de lecture authentifiée ; `version` évite une ancienne vidéo en cache après remplacement. */
  const contentUrl = (videoCv: VideoCv, path: "video" | "video/stream.m3u8" | "thumbnail") =>
    client.baseUrl === undefined
      ? null
      : `${client.baseUrl}${base}/${id(videoCv.id)}/${path}?v=${encodeURIComponent(videoCv.updatedAt)}`;

  const one = async (pending: Promise<ApiResult<unknown>>) =>
    expectShape(await pending, isVideoCvResponse);

  return {
    settings: async (token: string): Promise<ApiResult<{ settings: VideoCvSettings }>> =>
      expectShape(
        await client.get("/v1/candidate/video-cv-settings", { token }),
        isVideoCvSettingsResponse,
      ),
    list: async (token: string): Promise<ApiResult<{ items: VideoCv[] }>> =>
      expectShape(await client.get(base, { token }), isVideoCvListResponse),
    get: (token: string, videoCvId: string): Promise<ApiResult<{ videoCv: VideoCv }>> =>
      one(client.get(`${base}/${id(videoCvId)}`, { token })),
    create: (
      token: string,
      video: PickedFile,
      thumbnail: PickedFile,
    ): Promise<ApiResult<{ videoCv: VideoCv }>> =>
      one(client.upload(base, files(video, thumbnail), { token, ...upload, method: "POST" })),
    replaceMedia: (
      token: string,
      videoCvId: string,
      video: PickedFile,
      thumbnail: PickedFile,
    ): Promise<ApiResult<{ videoCv: VideoCv }>> =>
      one(
        client.upload(`${base}/${id(videoCvId)}/media`, files(video, thumbnail), {
          token,
          ...upload,
        }),
      ),
    updateMetadata: (
      token: string,
      videoCvId: string,
      metadata: VideoCvMetadataInput,
    ): Promise<ApiResult<{ videoCv: VideoCv }>> =>
      one(client.put(`${base}/${id(videoCvId)}/metadata`, metadata, { token })),
    /** Sous-titres (remplacement complet) ; `cues` vide : supprimés. */
    updateSubtitles: (
      token: string,
      videoCvId: string,
      subtitles: Subtitles,
    ): Promise<ApiResult<{ videoCv: VideoCv }>> =>
      one(client.put(`${base}/${id(videoCvId)}/subtitles`, subtitles, { token })),
    publish: (token: string, videoCvId: string): Promise<ApiResult<{ videoCv: VideoCv }>> =>
      one(client.post(`${base}/${id(videoCvId)}/publish`, undefined, { token })),
    archive: (token: string, videoCvId: string): Promise<ApiResult<{ videoCv: VideoCv }>> =>
      one(client.post(`${base}/${id(videoCvId)}/archive`, undefined, { token })),
    remove: (token: string, videoCvId: string): Promise<ApiResult<undefined>> =>
      client.delete(`${base}/${id(videoCvId)}`, { token }),
    /** Streaming adaptatif (HLS) s'il existe, sinon fichier progressif. */
    videoUrl: (videoCv: VideoCv) =>
      contentUrl(videoCv, videoCv.hasStream === true ? "video/stream.m3u8" : "video"),
    thumbnailUrl: (videoCv: VideoCv) => contentUrl(videoCv, "thumbnail"),
  };
}

export type VideoCvApi = ReturnType<typeof createVideoCvApi>;
