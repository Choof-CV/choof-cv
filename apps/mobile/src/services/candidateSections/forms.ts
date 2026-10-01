import { normalizeSearch } from "../referentials/search.ts";
import type {
  EducationInput,
  EducationKind,
  Education,
  Experience,
  ExperienceInput,
  SkillProposal,
} from "./types.ts";

/** Clés i18n des erreurs des éléments du profil (catalogue `sections.errors.*`). */
export type SectionErrorKey =
  | "sections.errors.required"
  | "sections.errors.tooLong"
  | "sections.errors.textInvalid"
  | "sections.errors.monthInvalid"
  | "sections.errors.yearInvalid"
  | "sections.errors.endRequired"
  | "sections.errors.endBeforeStart"
  | "sections.errors.referenceUnavailable"
  | "sections.errors.alreadyAdded"
  | "sections.errors.alreadyProposed"
  | "sections.errors.inCatalog"
  | "sections.errors.proposalInvalid"
  | "sections.errors.notWithdrawable"
  | "sections.errors.limitReached"
  | "sections.errors.profileRequired"
  | "sections.errors.notFound"
  | "sections.errors.invalidForm"
  | "sections.errors.sessionExpired"
  | "sections.errors.network"
  | "sections.errors.timeout"
  | "sections.errors.config"
  | "sections.errors.unexpected";

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
const CONTROL = /\p{Cc}/u;
const CONTROL_EXCEPT_NEWLINE = /(?!\n)\p{Cc}/u;

/** Texte d'une ligne : obligatoire ou non, borné, sans caractère de contrôle. */
function checkLine(value: string, max: number, required: boolean): SectionErrorKey | undefined {
  const text = value.trim();
  if (text === "") return required ? "sections.errors.required" : undefined;
  if (text.length > max) return "sections.errors.tooLong";
  if (CONTROL.test(text)) return "sections.errors.textInvalid";
  return undefined;
}

const orNull = (value: string): string | null => (value.trim() === "" ? null : value.trim());

/** Mois saisi `MM/AAAA` → `AAAA-MM` (API) ; `null` s'il est invalide. */
export function parseMonth(value: string): string | null {
  const match = /^(\d{1,2})\s*\/\s*(\d{4})$/.exec(value.trim());
  if (match === null) return null;
  const month = Number(match[1]);
  const year = Number(match[2]);
  if (month < 1 || month > 12 || year < MIN_YEAR || year > MAX_YEAR) return null;
  return `${String(year)}-${String(month).padStart(2, "0")}`;
}

/** Mois de l'API `AAAA-MM` → affichage et saisie `MM/AAAA`. */
export function formatMonth(value: string): string {
  const [year = "", month = ""] = value.split("-");
  return `${month}/${year}`;
}

/** Année saisie → entier 1900–2100 ; `null` si vide ; `undefined` si invalide. */
export function parseYear(value: string): number | null | undefined {
  const text = value.trim();
  if (text === "") return null;
  if (!/^\d{4}$/.test(text)) return undefined;
  const year = Number(text);
  return year < MIN_YEAR || year > MAX_YEAR ? undefined : year;
}

// Expériences.

export interface ExperienceForm {
  jobTitle: string;
  companyName: string;
  /** Saisie `MM/AAAA`. */
  startMonth: string;
  endMonth: string;
  isCurrent: boolean;
  description: string;
}
export type ExperienceField =
  "jobTitle" | "companyName" | "startMonth" | "endMonth" | "description";
export type ExperienceErrors = Partial<Record<ExperienceField, SectionErrorKey>>;

export const EMPTY_EXPERIENCE: ExperienceForm = {
  jobTitle: "",
  companyName: "",
  startMonth: "",
  endMonth: "",
  isCurrent: false,
  description: "",
};

export function experienceFormFrom(experience: Experience): ExperienceForm {
  return {
    jobTitle: experience.jobTitle,
    companyName: experience.companyName ?? "",
    startMonth: formatMonth(experience.startMonth),
    endMonth: experience.endMonth === null ? "" : formatMonth(experience.endMonth),
    isCurrent: experience.isCurrent,
    description: experience.description ?? "",
  };
}

/** Contrôles locaux, identiques à ceux de l'API (qui revalide tout). */
export function validateExperienceForm(form: ExperienceForm): ExperienceErrors {
  const errors: ExperienceErrors = {};
  const set = (field: ExperienceField, key: SectionErrorKey | undefined) => {
    if (key !== undefined) errors[field] = key;
  };
  set("jobTitle", checkLine(form.jobTitle, 120, true));
  set("companyName", checkLine(form.companyName, 120, false));
  const description = form.description.trim();
  if (description.length > 2000) errors.description = "sections.errors.tooLong";
  else if (CONTROL_EXCEPT_NEWLINE.test(description))
    errors.description = "sections.errors.textInvalid";

  const start = parseMonth(form.startMonth);
  if (form.startMonth.trim() === "") errors.startMonth = "sections.errors.required";
  else if (start === null) errors.startMonth = "sections.errors.monthInvalid";
  if (!form.isCurrent) {
    const end = parseMonth(form.endMonth);
    if (form.endMonth.trim() === "") errors.endMonth = "sections.errors.endRequired";
    else if (end === null) errors.endMonth = "sections.errors.monthInvalid";
    else if (start !== null && end < start) errors.endMonth = "sections.errors.endBeforeStart";
  }
  return errors;
}

/** Corps de l'API (formulaire déjà validé) : textes nettoyés, pas de fin pour une expérience actuelle. */
export function toExperienceInput(form: ExperienceForm): ExperienceInput {
  return {
    jobTitle: form.jobTitle.trim(),
    companyName: orNull(form.companyName),
    startMonth: parseMonth(form.startMonth) ?? "",
    endMonth: form.isCurrent ? null : parseMonth(form.endMonth),
    isCurrent: form.isCurrent,
    description: orNull(form.description),
  };
}

// Formations.

export interface EducationForm {
  kind: EducationKind;
  title: string;
  institution: string;
  /** Niveau du référentiel (diplômes uniquement). */
  educationLevelId: string | null;
  startYear: string;
  endYear: string;
}
export type EducationField =
  "kind" | "title" | "institution" | "educationLevelId" | "startYear" | "endYear";
export type EducationErrors = Partial<Record<EducationField, SectionErrorKey>>;

export const EMPTY_EDUCATION: EducationForm = {
  kind: "DEGREE",
  title: "",
  institution: "",
  educationLevelId: null,
  startYear: "",
  endYear: "",
};

export function educationFormFrom(education: Education): EducationForm {
  return {
    kind: education.kind,
    title: education.title,
    institution: education.institution ?? "",
    educationLevelId: education.educationLevel?.id ?? null,
    startYear: education.startYear === null ? "" : String(education.startYear),
    endYear: education.endYear === null ? "" : String(education.endYear),
  };
}

export function validateEducationForm(form: EducationForm): EducationErrors {
  const errors: EducationErrors = {};
  const set = (field: EducationField, key: SectionErrorKey | undefined) => {
    if (key !== undefined) errors[field] = key;
  };
  set("title", checkLine(form.title, 150, true));
  set("institution", checkLine(form.institution, 150, false));
  const start = parseYear(form.startYear);
  const end = parseYear(form.endYear);
  if (start === undefined) errors.startYear = "sections.errors.yearInvalid";
  if (end === undefined) errors.endYear = "sections.errors.yearInvalid";
  else if (end !== null && typeof start === "number" && end < start)
    errors.endYear = "sections.errors.endBeforeStart";
  return errors;
}

/** Corps de l'API (formulaire déjà validé) : le niveau n'est envoyé que pour un diplôme. */
export function toEducationInput(form: EducationForm): EducationInput {
  return {
    kind: form.kind,
    title: form.title.trim(),
    institution: orNull(form.institution),
    educationLevelId: form.kind === "DEGREE" ? form.educationLevelId : null,
    startYear: parseYear(form.startYear) ?? null,
    endYear: parseYear(form.endYear) ?? null,
  };
}

// Propositions de compétences (ajout manuel contrôlé).

/** Libellé envoyé : espaces de bord retirés, espaces internes réduits (comme l'API). */
export function cleanProposalLabel(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

/** Clé de doublon : normalisation de recherche des référentiels (3.A.2), espaces réduits (comme l'API). */
export function proposalKey(label: string): string {
  return normalizeSearch(cleanProposalLabel(label)).replace(/\s+/gu, " ").trim();
}

/**
 * Contrôles locaux d'une proposition (l'API revalide tout) : 2 à 80 caractères, au moins une lettre ou un
 * chiffre, sans caractère de contrôle, pas de doublon d'une proposition en attente ou acceptée.
 */
export function validateSkillProposal(
  value: string,
  existing: readonly SkillProposal[],
): SectionErrorKey | undefined {
  const label = cleanProposalLabel(value);
  if (label === "") return "sections.errors.required";
  // Comme l'API : longueur et caractères de contrôle (tabulation, saut de ligne…) sur la saisie brute.
  if (value.trim().length > 80) return "sections.errors.tooLong";
  if (CONTROL.test(value.trim())) return "sections.errors.textInvalid";
  if (label.length < 2 || !/[\p{L}\p{N}]/u.test(label.replaceAll("\u0640", "")))
    return "sections.errors.proposalInvalid";
  const key = proposalKey(label);
  const duplicate = existing.some(
    (proposal) => proposal.status !== "REJECTED" && proposalKey(proposal.label) === key,
  );
  return duplicate ? "sections.errors.alreadyProposed" : undefined;
}
