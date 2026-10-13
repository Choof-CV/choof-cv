import { apiClient } from "../api/index.ts";
import { createTeamApi } from "./team.ts";

export * from "./team.ts";

/** Équipe de l'entreprise (§7.2), client du Lot 1 (même adresse `EXPO_PUBLIC_API_URL`). */
export const teamApi = createTeamApi(apiClient);
