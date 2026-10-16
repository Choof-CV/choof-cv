import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import type { AuthApi } from "./authApi.ts";
import type { RegisterInput, SessionGrant, User, VerificationPending } from "./types.ts";
import { expectShape, isRecord, isText } from "../api/shape.ts";

interface IdentityUser {
  id: string;
  role: "candidate" | "recruiter";
  email: string;
  createdAt: string;
}
function isIdentityUser(value: unknown): value is IdentityUser {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    ["candidate", "recruiter"].includes(String(value["role"])) &&
    isText(value["email"]) &&
    isText(value["createdAt"])
  );
}
function user(value: IdentityUser): User {
  return {
    id: value.id,
    role: value.role === "candidate" ? "CANDIDATE" : "RECRUITER",
    email: value.email,
    phone: null,
    createdAt: value.createdAt,
  };
}
function refusal(
  code: string,
  status = 400,
  context?: Pick<ApiResult<unknown>, "requestId" | "durationMs">,
): ApiResult<never> {
  return {
    ok: false,
    error: { kind: "http", status, problem: { type: "about:blank", title: code, status, code } },
    requestId: context?.requestId ?? "",
    durationMs: context?.durationMs ?? 0,
  };
}
function isChallenge(value: unknown): value is { challengeId: string } {
  return isRecord(value) && isText(value["challengeId"]);
}

/** Keep Claude's original UI/contract; translate only authentication to the local recipe API. */
export function createRecipeAuthApi(client: ApiClient): AuthApi {
  const pending = new Map<string, { challengeId: string; password?: string; expiresAt: number }>();
  const key = (purpose: string, identifier: string) =>
    `${purpose}:${identifier.trim().toLowerCase()}`;
  async function challenge(
    identifier: string,
    purpose: "verify" | "reset",
    result: ApiResult<unknown>,
    password?: string,
  ): Promise<ApiResult<VerificationPending>> {
    const parsed = expectShape(result, isChallenge);
    if (!parsed.ok) return parsed;
    for (const [id, entry] of pending) if (entry.expiresAt <= Date.now()) pending.delete(id);
    const previous = pending.get(key(purpose, identifier));
    pending.set(key(purpose, identifier), {
      challengeId: parsed.data.challengeId,
      expiresAt: Date.now() + 600000,
      ...((password ?? previous?.password) ? { password: password ?? previous?.password } : {}),
    });
    const email = identifier.trim().toLowerCase();
    const split = email.indexOf("@");
    return {
      ...parsed,
      data: {
        verification: {
          channel: "EMAIL",
          destination: `${email.slice(0, 1)}***${email.slice(split)}`,
          expiresInSeconds: 600,
          resendAvailableInSeconds: 60,
        },
      },
    };
  }
  async function login(identifier: string, password: string): Promise<ApiResult<SessionGrant>> {
    const result = expectShape(
      await client.post("/v1/auth/login", { email: identifier.trim().toLowerCase(), password }),
      (value): value is { token: string; expiresAt: string } =>
        isRecord(value) && isText(value["token"]) && isText(value["expiresAt"]),
    );
    if (!result.ok) return result;
    const details = expectShape(
      await client.get("/v1/auth/me", { token: result.data.token }),
      isIdentityUser,
    );
    if (!details.ok) {
      await client.post("/v1/auth/logout", undefined, { token: result.data.token });
      return details;
    }
    return {
      ...result,
      data: {
        session: { token: result.data.token, expiresAt: result.data.expiresAt },
        user: user(details.data),
      },
    };
  }
  return {
    register: async (input: RegisterInput) => {
      if (
        !input.consents.terms ||
        !input.consents.privacy ||
        !input.consents.dataProcessing ||
        !input.consentDocuments ||
        Object.values(input.consentDocuments).some((value) => !value)
      )
        return refusal("CONSENT_REQUIRED");
      if (!input.identifier.includes("@")) return refusal("INVALID_IDENTIFIER");
      const legal = expectShape(
        await client.get("/v1/auth/legal"),
        (value): value is { version: string } => isRecord(value) && isText(value["version"]),
      );
      if (!legal.ok) return legal;
      const prefix = input.identifier.split("@")[0]?.slice(0, 120) ?? "";
      const result = await client.post("/v1/auth/signup", {
        email: input.identifier.trim().toLowerCase(),
        password: input.password,
        name: prefix.length >= 2 ? prefix : `Compte ${prefix}`,
        role: input.role === "CANDIDATE" ? "candidate" : "recruiter",
        language: input.language ?? "fr",
        termsVersion: legal.data.version,
        privacyVersion: legal.data.version,
        processingConsent: true,
        consentDocuments: {
          terms: input.consentDocuments.TERMS,
          privacy: input.consentDocuments.PRIVACY,
          dataProcessing: input.consentDocuments.DATA_PROCESSING,
        },
      });
      return challenge(input.identifier, "verify", result, input.password);
    },
    verify: async (identifier, code) => {
      const draft = pending.get(key("verify", identifier));
      if (!draft || draft.expiresAt <= Date.now()) {
        pending.delete(key("verify", identifier));
        return refusal("VERIFICATION_EXPIRED");
      }
      const result = await client.post("/v1/auth/verify", { challengeId: draft.challengeId, code });
      if (!result.ok) return result;
      pending.delete(key("verify", identifier));
      // Verification is complete even when automatic login cannot create a session.
      if (!draft.password) return refusal("ACCOUNT_VERIFIED_LOGIN_REQUIRED", 409, result);
      const session = await login(identifier, draft.password);
      return session.ok ? session : refusal("ACCOUNT_VERIFIED_LOGIN_REQUIRED", 409, session);
    },
    resendCode: async (identifier) =>
      challenge(
        identifier,
        "verify",
        await client.post("/v1/auth/resend", { email: identifier.trim().toLowerCase() }),
      ),
    forgotPassword: async (identifier) =>
      challenge(
        identifier,
        "reset",
        await client.post("/v1/auth/forgot-password", { email: identifier.trim().toLowerCase() }),
      ),
    resetPassword: async (identifier, code, password) => {
      const draft = pending.get(key("reset", identifier));
      if (!draft || draft.expiresAt <= Date.now()) {
        pending.delete(key("reset", identifier));
        return refusal("VERIFICATION_EXPIRED");
      }
      const result = await client.post("/v1/auth/reset-password", {
        challengeId: draft.challengeId,
        code,
        password,
      });
      if (!result.ok) return result;
      pending.delete(key("reset", identifier));
      return { ...result, data: undefined };
    },
    login,
    me: async (token) => {
      const result = expectShape(await client.get("/v1/auth/me", { token }), isIdentityUser);
      return result.ok ? { ...result, data: { user: user(result.data) } } : result;
    },
    logout: (token) => client.post("/v1/auth/logout", undefined, { token }),
  };
}
