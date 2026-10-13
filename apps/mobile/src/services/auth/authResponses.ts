import { isNullableText, isRecord, isText } from "../api/shape.ts";
import {
  ROLES,
  type SessionGrant,
  STAFF_ROLES,
  type User,
  type VerificationPending,
} from "./types.ts";

// Contrôle des réponses 2xx de `/v1/auth` (apps/api/src/auth/auth.schemas.ts) : une réponse inattendue
// (relais, page d'erreur, version d'API différente) devient une erreur `parse`, jamais une session douteuse.

export function isUser(value: unknown): value is User {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    (ROLES as readonly unknown[]).includes(value["role"]) &&
    isNullableText(value["email"]) &&
    isNullableText(value["phone"]) &&
    isText(value["createdAt"])
  );
}

export function isSessionGrant(value: unknown): value is SessionGrant {
  if (!isRecord(value) || !isRecord(value["session"])) return false;
  const session = value["session"];
  return (
    isText(session["token"]) &&
    session["token"] !== "" &&
    isText(session["expiresAt"]) &&
    isUser(value["user"])
  );
}

/** Session ouverte par un compte d'administration : refusée dans l'application (révoquée aussitôt). */
export function isStaffGrant(value: unknown): value is { session: { token: string } } {
  if (!isRecord(value) || !isRecord(value["session"]) || !isRecord(value["user"])) return false;
  const token = value["session"]["token"];
  return (
    isText(token) &&
    token !== "" &&
    (STAFF_ROLES as readonly unknown[]).includes(value["user"]["role"])
  );
}

export function isVerificationPending(value: unknown): value is VerificationPending {
  if (!isRecord(value) || !isRecord(value["verification"])) return false;
  const verification = value["verification"];
  return (
    (verification["channel"] === "EMAIL" || verification["channel"] === "SMS") &&
    isText(verification["destination"]) &&
    typeof verification["expiresInSeconds"] === "number" &&
    typeof verification["resendAvailableInSeconds"] === "number"
  );
}

export function isMe(value: unknown): value is { user: User } {
  return isRecord(value) && isUser(value["user"]);
}
