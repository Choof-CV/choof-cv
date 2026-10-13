import { apiClient } from "../api/index.ts";
import { createLiveEventsApi } from "./liveEvents.ts";

export * from "./liveEvents.ts";

/** Directs (§9.3), client du Lot 1 (même adresse `EXPO_PUBLIC_API_URL`). */
export const liveEventsApi = createLiveEventsApi(apiClient);
