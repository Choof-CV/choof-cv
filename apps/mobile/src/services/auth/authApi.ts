import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import { expectShape } from "../api/shape.ts";
import { isMe, isSessionGrant, isStaffGrant, isVerificationPending } from "./authResponses.ts";
import type { RegisterInput, SessionGrant, User, VerificationPending } from "./types.ts";

/**
 * Appels d'authentification (`/v1/auth`). Aucun secret n'est journalisé ni conservé ici ; chaque réponse
 * réussie est contrôlée avant d'être utilisée (forme inattendue → erreur `parse`).
 */
export function createAuthApi(client: ApiClient) {
  /**
   * Session d'un compte d'administration (Lot 3.K) : révoquée aussitôt et refusée (`STAFF_ACCOUNT`) ; ces comptes
   * utilisent la console d'administration, jamais l'application.
   */
  const session = async (result: ApiResult<unknown>): Promise<ApiResult<SessionGrant>> => {
    if (result.ok && isStaffGrant(result.data)) {
      await client.post("/v1/auth/logout", undefined, { token: result.data.session.token });
      return {
        ok: false,
        error: {
          kind: "http",
          status: 403,
          problem: { type: "about:blank", title: "", status: 403, code: "STAFF_ACCOUNT" },
        },
        requestId: result.requestId,
        durationMs: result.durationMs,
      };
    }
    return expectShape(result, isSessionGrant);
  };

  return {
    register: async (input: RegisterInput): Promise<ApiResult<VerificationPending>> =>
      expectShape(await client.post("/v1/auth/register", input), isVerificationPending),

    verify: async (identifier: string, code: string): Promise<ApiResult<SessionGrant>> =>
      session(await client.post("/v1/auth/verify", { identifier, code })),

    resendCode: async (identifier: string): Promise<ApiResult<VerificationPending>> =>
      expectShape(await client.post("/v1/auth/resend-code", { identifier }), isVerificationPending),

    /** Récupération du mot de passe (§9.2) : réponse identique que le compte existe ou non. */
    forgotPassword: async (identifier: string): Promise<ApiResult<VerificationPending>> =>
      expectShape(
        await client.post("/v1/auth/password/forgot", { identifier }),
        isVerificationPending,
      ),

    /** Nouveau mot de passe avec le code reçu ; toutes les sessions du compte sont révoquées. */
    resetPassword: (
      identifier: string,
      code: string,
      password: string,
    ): Promise<ApiResult<undefined>> =>
      client.post("/v1/auth/password/reset", { identifier, code, password }),

    login: async (identifier: string, password: string): Promise<ApiResult<SessionGrant>> =>
      session(await client.post("/v1/auth/login", { identifier, password })),

    me: async (token: string): Promise<ApiResult<{ user: User }>> =>
      expectShape(await client.get("/v1/auth/me", { token }), isMe),

    logout: (token: string): Promise<ApiResult<undefined>> =>
      client.post("/v1/auth/logout", undefined, { token }),
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;
