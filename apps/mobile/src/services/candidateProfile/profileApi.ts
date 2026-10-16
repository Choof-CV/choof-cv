import type { ApiClient } from "../api/client.ts";
import { expectShape } from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { isProfileResponse, isSavedProfileResponse } from "./responses.ts";
import type { CandidateProfile, CandidateProfileInput } from "./types.ts";

/**
 * Profil de base du candidat connecté (session obligatoire, rôle CANDIDAT). Réponses contrôlées avant usage
 * (forme inattendue → erreur `parse`).
 */
export function createProfileApi(client: ApiClient) {
  return {
    get: async (token: string): Promise<ApiResult<{ profile: CandidateProfile | null }>> =>
      expectShape(await client.get("/v1/candidate/profile", { token }), isProfileResponse),
    save: async (
      token: string,
      input: CandidateProfileInput,
    ): Promise<ApiResult<{ profile: CandidateProfile }>> =>
      expectShape(
        await client.put("/v1/candidate/profile", input, { token }),
        isSavedProfileResponse,
      ),
  };
}

export type ProfileApi = ReturnType<typeof createProfileApi>;
