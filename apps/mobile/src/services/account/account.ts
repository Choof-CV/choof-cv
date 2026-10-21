import type { ApiClient } from "../api/client.ts";
import { expectShape, isListOf, isNullableText, isOneOf, isRecord, isText } from "../api/shape.ts";
import type { ApiError, ApiResult } from "../api/types.ts";

// Compte de la session (`/v1/account`, Lot 10) : langue (§6.1, §13), push par catégorie (§5), copie des données
// et demande de suppression (§11, §15). Aucun identifiant de compte n'est envoyé : l'API retient la session.

export interface AccountPreferences {
  language: "fr" | "ar" | null;
  push: { messages: boolean; invitations: boolean; speedMeetings: boolean };
}

/** « Nouveaux talents pour vous » (`/v1/recruiter/talent-digest`, D-074) : fréquence choisie par le recruteur. */
export const TALENT_DIGEST_FREQUENCIES = ["WEEKLY", "DAILY", "OFF"] as const;
export type TalentDigestFrequency = (typeof TALENT_DIGEST_FREQUENCIES)[number];
const isTalentDigest = (value: unknown): value is { frequency: TalentDigestFrequency } =>
  isRecord(value) && isOneOf(TALENT_DIGEST_FREQUENCIES, value["frequency"]);

export interface DataRequest {
  id: string;
  kind: "EXPORT" | "DELETION";
  status: "PENDING" | "COMPLETED" | "CANCELLED";
  createdAt: string;
  handledAt: string | null;
}

export function isPreferences(value: unknown): value is AccountPreferences {
  if (!isRecord(value) || !isRecord(value["push"])) return false;
  const push = value["push"];
  return (
    (value["language"] === null || isOneOf(["fr", "ar"] as const, value["language"])) &&
    typeof push["messages"] === "boolean" &&
    typeof push["invitations"] === "boolean" &&
    typeof push["speedMeetings"] === "boolean"
  );
}

export function isDataRequest(value: unknown): value is DataRequest {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isOneOf(["EXPORT", "DELETION"] as const, value["kind"]) &&
    isOneOf(["PENDING", "COMPLETED", "CANCELLED"] as const, value["status"]) &&
    isText(value["createdAt"]) &&
    isNullableText(value["handledAt"])
  );
}

/** Copie des données : objet JSON au format `choofcv-export-v1`. */
export function isDataExport(
  value: unknown,
): value is Record<string, unknown> & { format: string } {
  return isRecord(value) && value["format"] === "choofcv-export-v1" && isRecord(value["account"]);
}

export function createAccountApi(client: ApiClient) {
  return {
    preferences: async (token: string): Promise<ApiResult<AccountPreferences>> =>
      expectShape(await client.get("/v1/account/preferences", { token }), isPreferences),
    setPreferences: async (
      token: string,
      preferences: AccountPreferences,
    ): Promise<ApiResult<AccountPreferences>> =>
      expectShape(
        await client.put("/v1/account/preferences", preferences, { token }),
        isPreferences,
      ),
    talentDigest: async (token: string): Promise<ApiResult<{ frequency: TalentDigestFrequency }>> =>
      expectShape(await client.get("/v1/recruiter/talent-digest", { token }), isTalentDigest),
    setTalentDigest: async (
      token: string,
      frequency: TalentDigestFrequency,
    ): Promise<ApiResult<{ frequency: TalentDigestFrequency }>> =>
      expectShape(
        await client.put("/v1/recruiter/talent-digest", { frequency }, { token }),
        isTalentDigest,
      ),
    exportData: async (token: string): Promise<ApiResult<Record<string, unknown>>> =>
      expectShape(await client.get("/v1/account/data-export", { token }), isDataExport),
    requests: async (token: string): Promise<ApiResult<{ items: DataRequest[] }>> =>
      expectShape(
        await client.get("/v1/account/data-requests", { token }),
        (value): value is { items: DataRequest[] } =>
          isRecord(value) && isListOf(value["items"], isDataRequest),
      ),
    requestDeletion: async (
      token: string,
      password: string,
    ): Promise<ApiResult<{ request: DataRequest }>> =>
      expectShape(
        await client.post("/v1/account/deletion-request", { password }, { token }),
        (value): value is { request: DataRequest } =>
          isRecord(value) && isDataRequest(value["request"]),
      ),
  };
}

export type AccountErrorKey =
  | "account.errors.sessionExpired"
  | "account.errors.invalidPassword"
  | "account.errors.network"
  | "account.errors.unavailable"
  | "account.errors.unexpected";

/** Erreur du client API → message (codes stables de l'API uniquement). */
export function describeAccountError(error: ApiError): {
  key: AccountErrorKey;
  sessionExpired: boolean;
} {
  const view = (key: AccountErrorKey, sessionExpired = false) => ({ key, sessionExpired });
  if (error.kind === "network" || error.kind === "timeout") return view("account.errors.network");
  if (error.kind !== "http") return view("account.errors.unexpected");
  if (error.status === 401) return view("account.errors.sessionExpired", true);
  if (
    error.status === 400 &&
    (error.problem?.errors ?? []).some((issue) => issue.code === "invalid_password")
  ) {
    return view("account.errors.invalidPassword");
  }
  return view(error.status >= 500 ? "account.errors.unavailable" : "account.errors.unexpected");
}
