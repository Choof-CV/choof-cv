import { apiClient } from "../api/index.ts";
import { createJobsApi } from "./jobsApi.ts";

export * from "./types.ts";
export * from "./jobs.ts";
export { PAGE_SIZE } from "./jobsApi.ts";

/** Offres, favoris et candidatures du candidat (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const jobsApi = createJobsApi(apiClient);
