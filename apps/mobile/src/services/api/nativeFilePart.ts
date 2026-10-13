import { File } from "expo-file-system";
import type { PickedFile } from "../candidateMedia/types.ts";
import { filePart } from "./filePart.ts";

/**
 * Ajoute un fichier de l'appareil à un formulaire multipart (application uniquement : module natif
 * `expo-file-system`). Le contenu est lu au moment de l'envoi.
 */
export function appendDeviceFile(form: FormData, field: string, file: PickedFile): void {
  form.append(field, filePart(file, (uri) => new File(uri).bytes()) as unknown as Blob);
}

/** Taille et morceau d'un fichier de l'appareil (envoi par morceaux, avec reprise). */
export function deviceFileSize(uri: string): number {
  return new File(uri).size;
}

export function readDeviceChunk(
  uri: string,
  position: number,
  length: number,
): Promise<Uint8Array> {
  const handle = new File(uri).open();
  try {
    handle.offset = position;
    return Promise.resolve(handle.readBytes(length));
  } finally {
    handle.close();
  }
}
