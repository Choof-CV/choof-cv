import type { PickedVideo } from "./types.ts";

/**
 * Envoi vidéo interrompu, conservé sur l'appareil pour être repris après la fermeture de l'application (CDC §12.2
 * « reprise d'un téléversement interrompu ») : vidéo choisie, session d'envoi du serveur (valable 24 h) et vidéo
 * remplacée. La reprise n'est proposée que si le serveur confirme la session pour le compte connecté ; effacé à
 * la fin de l'envoi, à l'abandon et à la déconnexion.
 */
export const PENDING_UPLOAD_KEY = "choofcv.videoCv.pendingUpload";
/** Durée de la session d'envoi côté serveur. */
export const PENDING_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PendingUpload {
  uploadId: string;
  video: PickedVideo;
  replaceId: string | null;
  savedAt: number;
}

const nullableNumber = (value: unknown) =>
  value === null || (typeof value === "number" && Number.isFinite(value));

function isPickedVideo(value: unknown): value is PickedVideo {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["uri"] === "string" &&
    v["uri"] !== "" &&
    typeof v["name"] === "string" &&
    typeof v["mimeType"] === "string" &&
    nullableNumber(v["size"]) &&
    nullableNumber(v["durationMs"]) &&
    nullableNumber(v["width"]) &&
    nullableNumber(v["height"])
  );
}

function isPendingUpload(value: unknown): value is PendingUpload {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["uploadId"] === "string" &&
    /^[0-9a-f-]{36}$/.test(v["uploadId"]) &&
    (v["replaceId"] === null || typeof v["replaceId"] === "string") &&
    typeof v["savedAt"] === "number" &&
    isPickedVideo(v["video"])
  );
}

interface Storage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

/** Adaptateur testable du stockage local ; une erreur de stockage ne bloque jamais l'envoi. */
export function createPendingUploadStore(storage: Storage, now: () => number = Date.now) {
  return {
    async save(pending: Omit<PendingUpload, "savedAt">): Promise<void> {
      try {
        await storage.setItem(PENDING_UPLOAD_KEY, JSON.stringify({ ...pending, savedAt: now() }));
      } catch {
        // Stockage indisponible : la reprise reste possible tant que l'application est ouverte.
      }
    },
    /** Envoi interrompu de moins de 24 h, ou null (absent, expiré ou illisible : effacé). */
    async load(): Promise<PendingUpload | null> {
      try {
        const raw = await storage.getItem(PENDING_UPLOAD_KEY);
        if (raw === null) return null;
        const value: unknown = JSON.parse(raw);
        if (isPendingUpload(value) && now() - value.savedAt <= PENDING_UPLOAD_MAX_AGE_MS)
          return value;
      } catch {
        // Valeur illisible : traitée comme absente.
      }
      await this.clear();
      return null;
    },
    async clear(): Promise<void> {
      try {
        await storage.removeItem(PENDING_UPLOAD_KEY);
      } catch {
        // Sans effet : la session du serveur expire d'elle-même.
      }
    },
  };
}
