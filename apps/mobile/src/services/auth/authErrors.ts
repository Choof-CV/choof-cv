import type { ApiError } from "../api/types.ts";

/** Clés i18n des erreurs d'authentification (catalogue `auth.errors.*`). */
export type AuthErrorKey =
  | "auth.errors.roleRequired"
  | "auth.errors.identifierRequired"
  | "auth.errors.invalidIdentifier"
  | "auth.errors.passwordLength"
  | "auth.errors.passwordMismatch"
  | "auth.errors.consentsRequired"
  | "auth.errors.codeFormat"
  | "auth.errors.invalidCredentials"
  | "auth.errors.alreadyRegistered"
  | "auth.errors.notVerified"
  | "auth.errors.suspended"
  | "auth.errors.deletionPending"
  | "auth.errors.staffAccount"
  | "auth.errors.codeInvalid"
  | "auth.errors.codeInvalidLast"
  | "auth.errors.codeExpired"
  | "auth.errors.codeInvalidOrExpired"
  | "auth.errors.verifiedLoginRequired"
  | "auth.errors.tooManyRequests"
  | "auth.errors.deliveryUnavailable"
  | "auth.errors.sessionExpired"
  | "auth.errors.invalidForm"
  | "auth.errors.network"
  | "auth.errors.timeout"
  | "auth.errors.unavailable"
  | "auth.errors.config"
  | "auth.errors.previewReadOnly"
  | "auth.errors.unexpected";

export type AuthField = "role" | "identifier" | "password" | "consents" | "code";

export interface AuthErrorView {
  /** Message général, déjà sous forme de clé i18n. */
  key: AuthErrorKey;
  /** Paramètres d'interpolation (secondes, essais restants). */
  params: Record<string, number>;
  /** Erreurs par champ (validation serveur `VALIDATION_FAILED`). */
  fields: Partial<Record<AuthField, AuthErrorKey>>;
  /** Le compte existe mais doit être vérifié par code. */
  needsVerification: boolean;
}

const FIELD_ERRORS: Record<AuthField, AuthErrorKey> = {
  role: "auth.errors.roleRequired",
  identifier: "auth.errors.invalidIdentifier",
  password: "auth.errors.passwordLength",
  consents: "auth.errors.consentsRequired",
  code: "auth.errors.codeFormat",
};

function isField(value: string): value is AuthField {
  return value in FIELD_ERRORS;
}

/**
 * Traduit une erreur du client API en message affichable. Seuls les codes stables de l'API (RFC 9457,
 * D-021) sont interprétés, jamais son texte.
 */
export function describeAuthError(error: ApiError): AuthErrorView {
  const view = (key: AuthErrorKey, params: Record<string, number> = {}): AuthErrorView => ({
    key,
    params,
    fields: {},
    needsVerification: false,
  });
  switch (error.kind) {
    case "network":
      return view("auth.errors.network");
    case "timeout":
      return view("auth.errors.timeout");
    case "config":
      return view("auth.errors.config");
    case "parse":
      return view("auth.errors.unexpected");
    case "http":
      break;
  }
  const problem = error.problem;
  if (problem?.code === "UNAUTHORIZED") {
    if (problem["reason"] === "INVALID_CREDENTIALS") return view("auth.errors.invalidCredentials");
    if (problem["reason"] === "INVALID_OR_EXPIRED_CODE")
      return view("auth.errors.codeInvalidOrExpired");
  }
  switch (problem?.code) {
    case "VALIDATION_FAILED": {
      const fields: AuthErrorView["fields"] = {};
      for (const issue of problem.errors ?? []) {
        const root = issue.path.split(".")[0] ?? "";
        const field = root === "consentDocuments" ? "consents" : root;
        if (isField(field)) {
          fields[field] = FIELD_ERRORS[field];
        }
      }
      return { ...view("auth.errors.invalidForm"), fields };
    }
    case "PREVIEW_READ_ONLY":
      return view("auth.errors.previewReadOnly");
    case "INVALID_CREDENTIALS":
      return view("auth.errors.invalidCredentials");
    case "IDENTIFIER_ALREADY_REGISTERED":
      return view("auth.errors.alreadyRegistered");
    case "ACCOUNT_NOT_VERIFIED":
      return { ...view("auth.errors.notVerified"), needsVerification: true };
    case "ACCOUNT_SUSPENDED":
      return view("auth.errors.suspended");
    case "ACCOUNT_DELETION_PENDING":
      return view("auth.errors.deletionPending");
    case "STAFF_ACCOUNT":
      return view("auth.errors.staffAccount");
    case "VERIFICATION_CODE_INVALID": {
      const remaining = problem["remainingAttempts"];
      if (typeof remaining !== "number") {
        return view("auth.errors.codeInvalid", { remaining: 0 });
      }
      return remaining > 0
        ? view("auth.errors.codeInvalid", { remaining })
        : view("auth.errors.codeInvalidLast");
    }
    case "VERIFICATION_CODE_EXPIRED":
    case "VERIFICATION_EXPIRED":
      return view("auth.errors.codeExpired");
    case "INVALID_OR_EXPIRED_CODE":
      return view("auth.errors.codeInvalidOrExpired");
    case "ACCOUNT_VERIFIED_LOGIN_REQUIRED":
      return view("auth.errors.verifiedLoginRequired");
    case "TOO_MANY_REQUESTS": {
      const seconds = problem["retryAfterSeconds"];
      return view("auth.errors.tooManyRequests", {
        seconds: typeof seconds === "number" ? seconds : 60,
      });
    }
    case "VERIFICATION_DELIVERY_UNAVAILABLE":
      return view("auth.errors.deliveryUnavailable");
    case "UNAUTHORIZED":
      return view("auth.errors.sessionExpired");
    default:
      // API ou dépendance indisponible (503, 500, 502/504 d'un relais) : un nouvel essai a du sens.
      return view(error.status >= 500 ? "auth.errors.unavailable" : "auth.errors.unexpected");
  }
}
