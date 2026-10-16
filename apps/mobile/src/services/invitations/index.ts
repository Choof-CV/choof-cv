import { apiClient } from "../api/index.ts";
import { createInvitationsApi } from "./invitationsApi.ts";

export * from "./types.ts";
export * from "./invitations.ts";

/** Invitations du Lot 3.I (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const invitationsApi = createInvitationsApi(apiClient);
