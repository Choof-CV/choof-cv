import { apiClient } from "../api/index.ts";
import { createMatchingApi } from "./matchingApi.ts";

export * from "./types.ts";
export * from "./matching.ts";

/** Matching du CDC §8 (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const matchingApi = createMatchingApi(apiClient);
