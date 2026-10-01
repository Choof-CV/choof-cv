import type { PickedFile } from "../candidateMedia/types.ts";

/**
 * Pièce de fichier d'un formulaire multipart, au format du `fetch` d'Expo (SDK 57 : `expo/fetch` remplace le
 * `fetch` global). Ce `fetch` ne prend PAS en charge les pièces React Native `{ uri, name, type }` (échec avant
 * tout envoi, vu comme une erreur réseau) : il lit le contenu par `bytes()` et reprend `name` (nom de fichier)
 * et `type` (type annoncé) dans l'en-tête de la pièce.
 */
export interface FilePart {
  name: string;
  type: string;
  bytes(): Promise<Uint8Array>;
}

/** Pièce pour un fichier choisi sur l'appareil ; `readBytes` lit le fichier désigné par son `uri`. */
export function filePart(
  file: PickedFile,
  readBytes: (uri: string) => Promise<Uint8Array>,
): FilePart {
  return { name: file.name, type: file.mimeType, bytes: () => readBytes(file.uri) };
}
