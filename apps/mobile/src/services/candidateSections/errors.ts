import type { ApiError } from "../api/types.ts";
import type { SectionErrorKey } from "./forms.ts";

export interface SectionErrorView<F extends string = string> {
  key: SectionErrorKey;
  fields: Partial<Record<F, SectionErrorKey>>;
  /** La session n'est plus valide : l'application doit ramener à la connexion. */
  sessionExpired: boolean;
}

/** Code d'erreur de champ de l'API (Zod ou service) → message. */
function fieldError(field: string, code: string): SectionErrorKey {
  switch (code) {
    case "too_big":
      return "sections.errors.tooLong";
    case "too_small":
    case "invalid_type":
      return "sections.errors.required";
    case "invalid_format":
      return field.endsWith("Month")
        ? "sections.errors.monthInvalid"
        : "sections.errors.invalidForm";
    case "unknown_or_inactive":
      return "sections.errors.referenceUnavailable";
    case "custom":
      if (field === "label") return "sections.errors.proposalInvalid";
      return field === "endMonth" || field === "endYear"
        ? "sections.errors.endBeforeStart"
        : "sections.errors.invalidForm";
    default:
      return field.endsWith("Year") ? "sections.errors.yearInvalid" : "sections.errors.invalidForm";
  }
}

/**
 * Erreur du client API → message des éléments du profil (codes stables de l'API uniquement, jamais son
 * texte). `fields` : champs du formulaire concerné, pour afficher l'erreur sous le bon champ.
 */
export function describeSectionError<F extends string>(
  error: ApiError,
  fields: readonly F[] = [],
): SectionErrorView<F> {
  const view = (key: SectionErrorKey, sessionExpired = false): SectionErrorView<F> => ({
    key,
    fields: {},
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("sections.errors.network");
    case "timeout":
      return view("sections.errors.timeout");
    case "config":
      return view("sections.errors.config");
    case "parse":
      return view("sections.errors.unexpected");
    case "http":
      break;
  }
  if (error.status === 401) {
    return view("sections.errors.sessionExpired", true);
  }
  if (error.status === 404) {
    return view("sections.errors.notFound");
  }
  const issues = error.problem?.errors ?? [];
  if (error.problem?.code === "CONFLICT") {
    const code = issues[0]?.code;
    if (issues[0]?.path === "profile") return view("sections.errors.profileRequired");
    if (code === "already_added") return view("sections.errors.alreadyAdded");
    if (code === "already_proposed") return view("sections.errors.alreadyProposed");
    if (code === "in_catalog") return view("sections.errors.inCatalog");
    if (code === "not_withdrawable") return view("sections.errors.notWithdrawable");
    if (code === "limit_reached") return view("sections.errors.limitReached");
    return view("sections.errors.unexpected");
  }
  if (error.problem?.code !== "VALIDATION_FAILED") {
    return view("sections.errors.unexpected");
  }
  const found: Partial<Record<F, SectionErrorKey>> = {};
  let reference = false;
  for (const issue of issues) {
    const field = issue.path.split(".")[0] ?? "";
    if (issue.code === "unknown_or_inactive") reference = true;
    if ((fields as readonly string[]).includes(field)) {
      found[field as F] ??= fieldError(field, issue.code);
    }
  }
  return {
    key: reference ? "sections.errors.referenceUnavailable" : "sections.errors.invalidForm",
    fields: found,
    sessionExpired: false,
  };
}
