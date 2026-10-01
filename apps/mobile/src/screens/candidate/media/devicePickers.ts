import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import {
  pickOutcome,
  type PickOutcome,
  withCameraPermission,
} from "../../../services/candidateMedia/index.ts";

/**
 * Photo carrée recadrée par l'utilisateur, réencodée (qualité 0,8) : image redressée, taille réduite ;
 * aucune donnée EXIF demandée (l'API retire aussi les métadonnées des JPEG).
 */
const PHOTO_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  allowsEditing: true,
  aspect: [1, 1],
  quality: 0.8,
  exif: false,
};
const PHOTO_FALLBACK = { name: "photo.jpg", mimeType: "image/jpeg" };

/** Galerie : sélecteur du système, aucune autorisation d'accès à toute la galerie n'est demandée. */
export async function pickPhotoFromLibrary(): Promise<PickOutcome> {
  return pickOutcome(await ImagePicker.launchImageLibraryAsync(PHOTO_OPTIONS), PHOTO_FALLBACK);
}

/** Appareil photo : autorisation demandée au moment de l'action seulement ; refus signalé. */
export async function takePhoto(): Promise<PickOutcome> {
  return withCameraPermission(ImagePicker.requestCameraPermissionsAsync, async () =>
    pickOutcome(await ImagePicker.launchCameraAsync(PHOTO_OPTIONS), PHOTO_FALLBACK),
  );
}

/** Document PDF (copie dans le cache de l'application, lisible pour l'envoi). */
export async function pickCvDocument(): Promise<PickOutcome> {
  const result = await DocumentPicker.getDocumentAsync({
    type: "application/pdf",
    copyToCacheDirectory: true,
    multiple: false,
  });
  return pickOutcome(result, { name: "cv.pdf", mimeType: "application/pdf" });
}

/**
 * Ouvre le CV : téléchargement authentifié dans le cache de l'application, puis ouverture avec une
 * application du téléphone (partage système). `false` si aucune application n'est disponible.
 */
export async function openCv(url: string, token: string): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false;
  const file = await File.downloadFileAsync(url, new File(Paths.cache, "cv-choofcv.pdf"), {
    headers: { Authorization: `Bearer ${token}` },
    idempotent: true,
  });
  await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
  return true;
}
