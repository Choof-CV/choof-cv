import { apiClient } from "../api/index.ts";
import { createSpeedMeetingsApi } from "./speedMeetingsApi.ts";

export * from "./types.ts";
export * from "./speedMeetings.ts";

/** Speed Meetings du CDC §9.4 (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const speedMeetingsApi = createSpeedMeetingsApi(apiClient);
