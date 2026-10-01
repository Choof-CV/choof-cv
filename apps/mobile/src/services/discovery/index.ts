import { apiClient } from "../api/index.ts";
import { createDiscoveryApi } from "./discoveryApi.ts";

export * from "./types.ts";
export * from "./discovery.ts";

/** Fil de découverte des candidats (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const discoveryApi = createDiscoveryApi(apiClient);
