import type { ApiError, ApiResult } from "../api/types.ts";

/**
 * Envoi d'une vidéo par morceaux, avec reprise (CDC §12.2 « reprise d'un téléversement interrompu ») : chaque
 * morceau est confirmé par le serveur, qui renvoie `receivedBytes`. Une coupure de réseau est réessayée
 * automatiquement (après relecture de l'avancement) ; au-delà, l'envoi s'arrête et `uploadId` permet de
 * reprendre plus tard au même endroit, sans renvoyer ce qui est déjà arrivé.
 */

export interface UploadSession {
  id: string;
  sizeBytes: number;
  receivedBytes: number;
  chunkSizeBytes: number;
}

export interface ChunkedUploadDeps {
  start: () => Promise<ApiResult<{ upload: UploadSession }>>;
  status: (uploadId: string) => Promise<ApiResult<{ upload: UploadSession }>>;
  send: (
    uploadId: string,
    position: number,
    bytes: Uint8Array,
  ) => Promise<ApiResult<{ upload: UploadSession }>>;
  /** Octets [position, position + length) du fichier. */
  read: (position: number, length: number) => Promise<Uint8Array>;
  onProgress?: (receivedBytes: number, sizeBytes: number) => void;
  /** Pause avant un nouvel essai (remplaçable dans les tests). */
  wait?: (ms: number) => Promise<void>;
}

export type ChunkedUploadResult =
  | { ok: true; uploadId: string }
  | { ok: false; error: ApiError; uploadId: string | null; receivedBytes: number };

/** Nouveaux essais automatiques après une coupure, avant d'arrêter l'envoi. */
export const UPLOAD_ATTEMPTS = 4;
const transient = (error: ApiError) =>
  error.kind === "network" ||
  error.kind === "timeout" ||
  (error.kind === "http" && (error.status === 503 || error.status === 502 || error.status === 504));

/** Position attendue par le serveur (409 `unexpected_position`), si elle est donnée. */
function expectedPosition(error: ApiError): number | null {
  if (error.kind !== "http" || error.status !== 409) return null;
  const received = (error.problem as { receivedBytes?: unknown } | undefined)?.receivedBytes;
  return typeof received === "number" && Number.isSafeInteger(received) ? received : null;
}

/** Envoie le fichier ; `resumeId` : session à reprendre (son avancement est relu sur le serveur). */
export async function uploadInChunks(
  deps: ChunkedUploadDeps,
  resumeId: string | null = null,
): Promise<ChunkedUploadResult> {
  const wait = deps.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let session: UploadSession | null = null;
  if (resumeId !== null) {
    const status = await deps.status(resumeId);
    // Session expirée ou inconnue : on recommence avec une nouvelle.
    if (status.ok) session = status.data.upload;
    else if (!(status.error.kind === "http" && status.error.status === 404)) {
      return { ok: false, error: status.error, uploadId: resumeId, receivedBytes: 0 };
    }
  }
  if (session === null) {
    const started = await deps.start();
    if (!started.ok) return { ok: false, error: started.error, uploadId: null, receivedBytes: 0 };
    session = started.data.upload;
  }
  let received = session.receivedBytes;
  deps.onProgress?.(received, session.sizeBytes);
  let failures = 0;
  while (received < session.sizeBytes) {
    const length = Math.min(session.chunkSizeBytes, session.sizeBytes - received);
    const bytes = await deps.read(received, length);
    const result = await deps.send(session.id, received, bytes);
    if (result.ok) {
      received = result.data.upload.receivedBytes;
      failures = 0;
      deps.onProgress?.(received, session.sizeBytes);
      continue;
    }
    const expected = expectedPosition(result.error);
    if (expected !== null) {
      // Morceau déjà reçu (réponse perdue) ou décalage : reprendre où le serveur en est.
      received = expected;
      deps.onProgress?.(received, session.sizeBytes);
      continue;
    }
    failures += 1;
    if (!transient(result.error) || failures >= UPLOAD_ATTEMPTS) {
      return { ok: false, error: result.error, uploadId: session.id, receivedBytes: received };
    }
    await wait(1000 * 2 ** (failures - 1));
    const status = await deps.status(session.id);
    if (status.ok) received = status.data.upload.receivedBytes;
  }
  return { ok: true, uploadId: session.id };
}
