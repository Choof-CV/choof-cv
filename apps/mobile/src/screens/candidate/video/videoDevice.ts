import * as ImagePicker from "expo-image-picker";
import * as VideoThumbnails from "expo-video-thumbnails";
import { withCameraPermission } from "../../../services/candidateMedia/index.ts";
import type { PickedFile } from "../../../services/candidateMedia/types.ts";
import { pickVideoOutcome, type PickedVideo } from "../../../services/videoCv/index.ts";

export type VideoPick =
  { status: "picked"; video: PickedVideo } | { status: "canceled" } | { status: "denied" };

/**
 * Enregistrement avec l'appareil photo du système, caméra frontale, durée limitée au maximum réglé.
 * Autorisation de l'appareil photo demandée au moment de l'action ; le son (micro) est demandé par
 * l'enregistreur du système lui-même. Qualité moyenne sur iOS (fichier allégé avant envoi).
 */
export async function recordVideo(maxDurationSeconds: number): Promise<VideoPick> {
  return withCameraPermission(ImagePicker.requestCameraPermissionsAsync, async () =>
    pickVideoOutcome(
      await ImagePicker.launchCameraAsync({
        mediaTypes: ["videos"],
        cameraType: ImagePicker.CameraType.front,
        videoMaxDuration: maxDurationSeconds,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
      }),
    ),
  );
}

/**
 * Import depuis la galerie (sélecteur du système, sans autorisation d'accès à toute la galerie). Sur iOS, la
 * vidéo est réencodée en 720p (compression) ; sur Android, elle est envoyée telle quelle (voir rapport 3.E).
 */
export async function importVideo(maxDurationSeconds: number): Promise<VideoPick> {
  return pickVideoOutcome(
    await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      videoMaxDuration: maxDurationSeconds,
      videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
    }),
  );
}

/** Miniature générée sur l'appareil à partir de la vidéo (image JPEG), envoyée avec elle. */
export async function thumbnailOf(video: PickedVideo): Promise<PickedFile> {
  const thumbnail = await VideoThumbnails.getThumbnailAsync(video.uri, {
    time: 1000,
    quality: 0.7,
  });
  return { uri: thumbnail.uri, name: "miniature.jpg", mimeType: "image/jpeg", size: null };
}
