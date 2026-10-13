import type { ApiError } from "../api/types.ts";
import type { FieldErrors, ProfileErrorKey, ProfileField } from "./form.ts";

export interface ProfileErrorView {
  key: ProfileErrorKey;
  fields: FieldErrors;
  /** La session n'est plus valide : l'application doit ramener à la connexion. */
  sessionExpired: boolean;
}

const FIELDS: readonly ProfileField[] = [
  "firstName",
  "lastName",
  "headline",
  "cityId",
  "mobilityRegionIds",
  "availableFrom",
  "workTypes",
  "visibility",
];

function fieldError(field: ProfileField, code: string): ProfileErrorKey {
  switch (field) {
    case "firstName":
    case "lastName":
      return code === "too_big" ? "profile.errors.nameTooLong" : "profile.errors.nameRequired";
    case "headline":
      return code === "too_big" ? "profile.errors.headlineTooLong" : "profile.errors.textInvalid";
    case "cityId":
      return "profile.errors.cityUnavailable";
    case "mobilityRegionIds":
      return "profile.errors.regionUnavailable";
    case "availableFrom":
      if (code === "date_in_past") return "profile.errors.dateInPast";
      return code === "custom" ? "profile.errors.dateRequired" : "profile.errors.dateInvalid";
    case "visibility":
      return "profile.errors.visibilityRequired";
    case "workTypes":
      return "profile.errors.invalidForm";
  }
}

/** Erreur du client API → message du profil (codes stables de l'API uniquement, jamais son texte). */
export function describeProfileError(error: ApiError): ProfileErrorView {
  const view = (key: ProfileErrorKey, sessionExpired = false): ProfileErrorView => ({
    key,
    fields: {},
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("profile.errors.network");
    case "timeout":
      return view("profile.errors.timeout");
    case "config":
      return view("profile.errors.config");
    case "parse":
      return view("profile.errors.unexpected");
    case "http":
      break;
  }
  if (error.status === 401) {
    return view("profile.errors.sessionExpired", true);
  }
  if (error.problem?.code !== "VALIDATION_FAILED") {
    // API indisponible (500, 503, 502/504 d'un relais) : un nouvel essai a du sens.
    return view(error.status >= 500 ? "profile.errors.unavailable" : "profile.errors.unexpected");
  }
  const fields: FieldErrors = {};
  for (const issue of error.problem.errors ?? []) {
    const field = issue.path.split(".")[0] ?? "";
    if ((FIELDS as readonly string[]).includes(field)) {
      fields[field as ProfileField] ??= fieldError(field as ProfileField, issue.code);
    }
  }
  return { key: "profile.errors.invalidForm", fields, sessionExpired: false };
}
