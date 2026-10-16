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
