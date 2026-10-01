import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import type { CandidateProfile, CandidateProfileInput } from "./types.ts";

/** Profil de base du candidat connecté (session obligatoire, rôle CANDIDAT). */
export function createProfileApi(client: ApiClient) {
  return {
    get: (token: string): Promise<ApiResult<{ profile: CandidateProfile | null }>> =>
      client.get("/v1/candidate/profile", { token }),
    save: (
      token: string,
      input: CandidateProfileInput,
    ): Promise<ApiResult<{ profile: CandidateProfile }>> =>
      client.put("/v1/candidate/profile", input, { token }),
  };
}

export type ProfileApi = ReturnType<typeof createProfileApi>;
