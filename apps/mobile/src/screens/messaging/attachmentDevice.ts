import { Platform } from "react-native";
import { downloadPrivateFile } from "../../services/browserDownload.ts";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { pickOutcome, type PickOutcome } from "../../services/candidateMedia/index.ts";

/** Document PDF (copie dans le cache de l'application, lisible pour l'envoi). */
export async function pickPdf(): Promise<PickOutcome> {
  const result = await DocumentPicker.getDocumentAsync({
    type: "application/pdf",
    copyToCacheDirectory: true,
    multiple: false,
  });
  return pickOutcome(result, { name: "document.pdf", mimeType: "application/pdf" });
}

/**
 * Photo de la galerie (sélecteur du système, aucune autorisation d'accès à toute la galerie), réencodée en JPEG
 * sans recadrage ; métadonnées EXIF non demandées (l'API les retire aussi).
 */
export async function pickImage(): Promise<PickOutcome> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
    exif: false,
  });
  return pickOutcome(result, { name: "photo.jpg", mimeType: "image/jpeg" });
}

/**
 * Ouvre une pièce jointe : téléchargement authentifié dans le cache de l'application, puis ouverture avec une
 * application du téléphone (partage système). `false` si aucune application n'est disponible.
 */
export async function openAttachment(
  url: string,
  token: string,
  filename: string,
  mimeType: string,
): Promise<boolean> {
  if (Platform.OS === "web") return downloadPrivateFile(url, token, filename);
  if (!(await Sharing.isAvailableAsync())) return false;
  const safe = filename.replace(/[\\/:*?"<>|]/g, "_");
  const file = await File.downloadFileAsync(url, new File(Paths.cache, `choofcv-${safe}`), {
    headers: { Authorization: `Bearer ${token}` },
    idempotent: true,
  });
  await Sharing.shareAsync(file.uri, { mimeType });
  return true;
}
