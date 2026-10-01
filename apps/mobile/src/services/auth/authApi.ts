import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import type { RegisterInput, SessionGrant, User, VerificationPending } from "./types.ts";

/** Appels d'authentification (`/v1/auth`). Aucun secret n'est journalisé ni conservé ici. */
export function createAuthApi(client: ApiClient) {
  return {
    register: (input: RegisterInput): Promise<ApiResult<VerificationPending>> =>
      client.post("/v1/auth/register", input),

    verify: (identifier: string, code: string): Promise<ApiResult<SessionGrant>> =>
      client.post("/v1/auth/verify", { identifier, code }),

    resendCode: (identifier: string): Promise<ApiResult<VerificationPending>> =>
      client.post("/v1/auth/resend-code", { identifier }),

    login: (identifier: string, password: string): Promise<ApiResult<SessionGrant>> =>
      client.post("/v1/auth/login", { identifier, password }),

    me: (token: string): Promise<ApiResult<{ user: User }>> => client.get("/v1/auth/me", { token }),

    logout: (token: string): Promise<ApiResult<undefined>> =>
      client.post("/v1/auth/logout", undefined, { token }),
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;
