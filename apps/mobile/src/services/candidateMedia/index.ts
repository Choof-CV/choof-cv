import { apiClient } from "../api/index.ts";
import { appendDeviceFile } from "../api/nativeFilePart.ts";
import { createMediaApi } from "./mediaApi.ts";

export {
  checkCv,
  checkPhoto,
  describeMediaError,
  formatFileSize,
  type MediaErrorKey,
  type MediaErrorView,
  pickOutcome,
  withCameraPermission,
} from "./media.ts";
export { UPLOAD_TIMEOUT_MS } from "./mediaApi.ts";
export * from "./types.ts";

/** Photo et CV du candidat (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const mediaApi = createMediaApi(apiClient, (form, file) =>
  appendDeviceFile(form, "file", file),
);
