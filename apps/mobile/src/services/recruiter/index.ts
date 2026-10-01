import { apiClient } from "../api/index.ts";
import { appendDeviceFile } from "../api/nativeFilePart.ts";
import { createRecruiterApi } from "./recruiterApi.ts";

export * from "./types.ts";
export * from "./recruiter.ts";

/** Espace recruteur (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const recruiterApi = createRecruiterApi(apiClient, (form, file) =>
  appendDeviceFile(form, "file", file),
);
