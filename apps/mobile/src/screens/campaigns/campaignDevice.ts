import * as ImagePicker from "expo-image-picker";
import * as VideoThumbnails from "expo-video-thumbnails";
import { File } from "expo-file-system";
import { Platform } from "react-native";
import { appendDeviceFile } from "../../services/api/nativeFilePart.ts";
import type { PickedFile } from "../../services/candidateMedia/types.ts";
import {
  checkCampaignMedia,
  campaignFilename,
  type PickedCampaignMedia,
} from "../../services/campaigns/campaignMedia.ts";

function inferredMime(name: string, kind: "IMAGE" | "VIDEO") {
  const ext = name.split("?")[0]?.split(".").at(-1)?.toLowerCase();
  return ext === "png"
    ? "image/png"
    : ext === "jpg" || ext === "jpeg"
      ? "image/jpeg"
      : ext === "mov"
        ? "video/quicktime"
        : ext === "mp4"
          ? "video/mp4"
          : kind === "IMAGE"
            ? "image/jpeg"
            : "video/mp4";
}

/** Extract a real browser video frame without adding a native-only thumbnail dependency to the web path. */
async function browserVideo(
  uri: string,
): Promise<{ thumbnail: PickedFile; width: number; height: number; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const timeout = setTimeout(() => finish(new Error("thumbnail_timeout")), 15_000);
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      video.onloadedmetadata = video.onseeked = video.onerror = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (error) reject(error);
    };
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(0.1, video.duration / 2);
    };
    video.onerror = () => finish(new Error("thumbnail_failed"));
    video.onseeked = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const context = canvas.getContext("2d");
        if (!context || !canvas.width || !canvas.height) throw new Error("thumbnail_failed");
        context.drawImage(video, 0, 0);
        const thumbnail: PickedFile = {
          uri: canvas.toDataURL("image/jpeg", 0.8),
          name: "miniature.jpg",
          mimeType: "image/jpeg",
          size: null,
        };
        const result = {
          thumbnail,
          width: canvas.width,
          height: canvas.height,
          durationMs: Math.round(video.duration * 1000),
        };
        finish();
        resolve(result);
      } catch (error) {
        finish(error instanceof Error ? error : new Error("thumbnail_failed"));
      }
    };
    video.src = uri;
  });
}

export async function pickCampaignMedia(
  kind: "IMAGE" | "VIDEO",
  camera: boolean,
): Promise<
  | { status: "picked"; media: PickedCampaignMedia }
  | { status: "canceled" | "denied" }
  | { status: "invalid"; problem: ReturnType<typeof checkCampaignMedia> }
> {
  if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted)
    return { status: "denied" };
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: kind === "IMAGE" ? ["images"] : ["videos"],
    quality: 0.85,
    exif: false,
    videoMaxDuration: 90,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
  };
  const result = camera
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.[0]) return { status: "canceled" };
  const asset = result.assets[0];
  const mimeType = asset.mimeType || asset.file?.type || inferredMime(asset.uri, kind);
  const name = campaignFilename(asset.fileName ?? "annonce", mimeType);
  const media: PickedCampaignMedia = {
    uri: asset.uri,
    name,
    mimeType,
    size: asset.fileSize ?? asset.file?.size ?? null,
    kind,
    width: asset.width,
    height: asset.height,
    durationMs: kind === "VIDEO" ? (asset.duration ?? null) : null,
    thumbnail: null,
    ...(asset.file ? { browserFile: asset.file } : {}),
  };
  if (media.size === null && Platform.OS !== "web") media.size = new File(media.uri).size;
  if (kind === "VIDEO" && Platform.OS === "web")
    Object.assign(media, await browserVideo(media.uri));
  const problem = checkCampaignMedia(media);
  if (problem) return { status: "invalid", problem };
  if (kind === "VIDEO" && media.thumbnail === null) {
    const thumbnail = await VideoThumbnails.getThumbnailAsync(media.uri, {
      time: Math.min(500, (media.durationMs ?? 1000) / 2),
      quality: 0.8,
    });
    media.thumbnail = {
      uri: thumbnail.uri,
      name: "miniature.jpg",
      mimeType: "image/jpeg",
      size: null,
    };
  }
  return { status: "picked", media };
}

export async function campaignMediaForm(media: PickedCampaignMedia): Promise<FormData> {
  const form = new FormData();
  const append = async (field: string, file: PickedFile, blob?: Blob) => {
    if (Platform.OS === "web") {
      const content = blob ?? (await (await fetch(file.uri)).blob());
      form.append(field, content, file.name);
    } else appendDeviceFile(form, field, file);
  };
  await append("file", media, media.browserFile);
  if (media.thumbnail) await append("thumbnail", media.thumbnail);
  return form;
}
