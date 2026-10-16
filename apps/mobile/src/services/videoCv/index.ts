import { apiClient } from "../api/index.ts";
import { appendDeviceFile } from "../api/nativeFilePart.ts";
import { createVideoCvApi } from "./videoCvApi.ts";

export * from "./types.ts";
export * from "./videoCv.ts";
export { VIDEO_UPLOAD_TIMEOUT_MS } from "./videoCvApi.ts";

/** CV vidéo du candidat (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const videoCvApi = createVideoCvApi(apiClient, appendDeviceFile);
