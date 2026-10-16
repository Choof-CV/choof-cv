import { apiClient } from "../api/index.ts";
import { appendDeviceFile } from "../api/nativeFilePart.ts";
import { createMessagingApi } from "./messagingApi.ts";

export * from "./types.ts";
export * from "./messaging.ts";
export { ATTACHMENT_UPLOAD_TIMEOUT_MS, type MessagingApi } from "./messagingApi.ts";

const appendAttachment = (form: FormData, file: Parameters<typeof appendDeviceFile>[2]) =>
  appendDeviceFile(form, "file", file);

/** Messagerie de chaque espace (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const messagingApis = {
  CANDIDATE: createMessagingApi(apiClient, "candidate", appendAttachment),
  RECRUITER: createMessagingApi(apiClient, "recruiter", appendAttachment),
} as const;
