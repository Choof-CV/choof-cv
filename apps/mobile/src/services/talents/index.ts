import { apiClient } from "../api/index.ts";
import { createTalentsApi } from "./talentsApi.ts";

export * from "./talentsApi.ts";

/** Fil public des CV vidéo, visible sans compte (même adresse `EXPO_PUBLIC_API_URL`). */
export const talentsApi = createTalentsApi(apiClient);
