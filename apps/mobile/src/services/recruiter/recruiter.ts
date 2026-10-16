import type { ApiError } from "../api/types.ts";
import { checkPhoto } from "../candidateMedia/media.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import type { LabelledRef } from "../candidateProfile/types.ts";
import type { ApplicationStatus, LanguageLevel } from "../jobs/types.ts";
import type {
  Company,
  CompanyInput,
  CompanySize,
  JobOfferInput,
  JobOfferStatus,
  JobTransition,
  RecruiterJob,
  RecruiterStatus,
} from "./types.ts";

/** Étapes d'avancement d'une candidature (frise) ; la décision finale est indiquée à part. */
export const PIPELINE_STEPS = ["SENT", "VIEWED", "SHORTLISTED", "INTERVIEW"] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];
export type PipelineStepState = "done" | "current" | "upcoming";

export interface Pipeline {
  steps: { status: PipelineStep; state: PipelineStepState }[];
  /** Décision finale (retenue, refusée) ou retrait du candidat ; `null` tant qu'aucune n'est prise. */
  decision: "HIRED" | "REJECTED" | "WITHDRAWN" | null;
}

const isPipelineStep = (status: ApplicationStatus): status is PipelineStep =>
  (PIPELINE_STEPS as readonly string[]).includes(status);

/**
 * Frise d'une candidature : étapes franchies, étape en cours, étapes à venir. Après une décision ou un retrait,
 * l'avancement s'arrête à la dernière étape atteinte (d'après l'historique).
 */
export function applicationPipeline(
  status: ApplicationStatus,
  history: readonly { to: ApplicationStatus }[],
): Pipeline {
  const decision =
    status === "HIRED" || status === "REJECTED" || status === "WITHDRAWN" ? status : null;
  const reached: PipelineStep =
    decision === null && isPipelineStep(status)
      ? status
      : (history
          .map((entry) => entry.to)
          .filter(isPipelineStep)
          .pop() ?? "SENT");
  const index = PIPELINE_STEPS.indexOf(reached);
  return {
    steps: PIPELINE_STEPS.map((step, position) => ({
      status: step,
      state:
        position < index || (decision !== null && position === index)
          ? "done"
          : position === index
            ? "current"
            : "upcoming",
    })),
    decision,
  };
}

/** Action principale proposée au recruteur : le statut suivant permis, vers l'avant (jamais le refus). */
export function primaryTransition(allowed: readonly RecruiterStatus[]): RecruiterStatus | null {
  for (const status of ["SHORTLISTED", "INTERVIEW", "HIRED"] as const) {
    if (allowed.includes(status)) return status;
  }
  return null;
}

/** Clés i18n des erreurs (catalogue `recruiter.errors.*`). */
export type RecruiterErrorKey =
  | "recruiter.errors.companyRequired"
  | "recruiter.errors.companyExists"
  | "recruiter.errors.invalidForm"
  | "recruiter.errors.referenceUnavailable"
  | "recruiter.errors.invalidStatus"
  | "recruiter.errors.incomplete"
  | "recruiter.errors.deadlinePassed"
  | "recruiter.errors.publicationLimit"
  | "recruiter.errors.publicationLimitUnconfigured"
  | "recruiter.errors.invalidTransition"
  | "recruiter.errors.notFound"
  | "recruiter.errors.tooLarge"
  | "recruiter.errors.invalidImage"
  | "recruiter.errors.storageUnavailable"
  | "recruiter.errors.forbidden"
  | "recruiter.errors.tooManyRequests"
  | "recruiter.errors.listOutdated"
  | "recruiter.errors.unavailable"
  | "recruiter.errors.uploadInterrupted"
  | "recruiter.errors.pickerFailed"
  | "recruiter.errors.companyRestricted"
  | "recruiter.errors.sessionExpired"
  | "recruiter.errors.network"
  | "recruiter.errors.timeout"
  | "recruiter.errors.config"
  | "recruiter.errors.unexpected";

export interface RecruiterErrorView {
  key: RecruiterErrorKey;
  sessionExpired: boolean;
}

/** Erreur du client API → message (codes stables de l'API uniquement). */
export function describeRecruiterError(error: ApiError): RecruiterErrorView {
  const view = (key: RecruiterErrorKey, sessionExpired = false): RecruiterErrorView => ({
    key,
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("recruiter.errors.network");
    case "timeout":
      return view("recruiter.errors.timeout");
    case "config":
      return view("recruiter.errors.config");
    case "parse":
      return view("recruiter.errors.unexpected");
    case "http":
      break;
  }
  const issues = error.problem?.errors ?? [];
  const has = (code: string) => issues.some((issue) => issue.code === code);
  switch (error.status) {
    case 401:
      return view("recruiter.errors.sessionExpired", true);
    case 404:
      return view("recruiter.errors.notFound");
    case 409:
      if (has("company_exists")) return view("recruiter.errors.companyExists");
      if (issues.some((issue) => issue.path === "company" && issue.code === "required")) {
        return view("recruiter.errors.companyRequired");
      }
      if (has("publication_limit")) return view("recruiter.errors.publicationLimit");
      if (has("publication_limit_unconfigured"))
        return view("recruiter.errors.publicationLimitUnconfigured");
      if (has("past")) return view("recruiter.errors.deadlinePassed");
      if (has("required")) return view("recruiter.errors.incomplete");
      if (has("invalid_status")) return view("recruiter.errors.invalidStatus");
      if (has("invalid_transition")) return view("recruiter.errors.invalidTransition");
      return view("recruiter.errors.unexpected");
    case 400:
      if (has("unknown_or_inactive")) return view("recruiter.errors.referenceUnavailable");
      // Pagination : curseur refusé (liste modifiée entre deux pages) → recharger depuis le début.
      if (issues.some((issue) => issue.path === "cursor")) {
        return view("recruiter.errors.listOutdated");
      }
      return view("recruiter.errors.invalidForm");
    case 403:
      // Entreprise refusée ou restreinte par l'administration (Lot 3.K) : actions sortantes bloquées.
      if (issues.some((issue) => issue.path === "company" && issue.code === "restricted")) {
        return view("recruiter.errors.companyRestricted");
      }
      return view("recruiter.errors.forbidden");
    case 429:
      return view("recruiter.errors.tooManyRequests");
    case 413:
      return view("recruiter.errors.tooLarge");
    case 415:
    case 422:
      return view("recruiter.errors.invalidImage");
    case 503:
      return view("recruiter.errors.storageUnavailable");
    default:
      // API indisponible (500, 502/504 d'un relais) : un nouvel essai a du sens.
      return view(
        error.status >= 500 ? "recruiter.errors.unavailable" : "recruiter.errors.unexpected",
      );
  }
}

/**
 * Erreur pendant l'envoi du logo : une coupure réseau ou un délai dépassé est présenté comme un envoi
 * interrompu ; les autres erreurs comme pour tout appel.
 */
export function describeLogoUploadError(error: ApiError): RecruiterErrorView {
  if (error.kind === "network" || error.kind === "timeout") {
    return { key: "recruiter.errors.uploadInterrupted", sessionExpired: false };
  }
  return describeRecruiterError(error);
}

/** L'API a refusé l'action faute de fiche entreprise (409) : l'écran oriente vers sa création. */
export function needsCompany(key: string): boolean {
  return key === "recruiter.errors.companyRequired";
}

/** Contrôle du logo avant envoi (mêmes règles que la photo côté API : JPEG, PNG ou WebP, 5 Mo au plus). */
export function checkLogo(file: PickedFile): RecruiterErrorKey | undefined {
  const problem = checkPhoto(file);
  if (problem === undefined) return undefined;
  return problem === "media.errors.tooLarge"
    ? "recruiter.errors.tooLarge"
    : "recruiter.errors.invalidImage";
}

/** Actions permises selon le statut de l'offre (mêmes règles que l'API). */
export function jobActions(job: Pick<RecruiterJob, "status" | "missingForPublication">) {
  const status: JobOfferStatus = job.status;
  return {
    canEdit: status === "DRAFT" || status === "PUBLISHED" || status === "PAUSED",
    canPublish: status === "DRAFT" && job.missingForPublication.length === 0,
    canPause: status === "PUBLISHED",
    canResume: status === "PAUSED",
    canClose: status === "PUBLISHED" || status === "PAUSED",
    canArchive: status === "DRAFT" || status === "CLOSED",
    canDuplicate: true,
  } satisfies Record<string, boolean>;
}

/** Ordre d'affichage des actions de cycle de vie. */
export const JOB_TRANSITION_ORDER: readonly JobTransition[] = [
  "publish",
  "pause",
  "resume",
  "close",
  "archive",
];

export function transitionAllowed(
  job: Pick<RecruiterJob, "status" | "missingForPublication">,
  transition: JobTransition,
): boolean {
  const actions = jobActions(job);
  return {
    publish: actions.canPublish,
    pause: actions.canPause,
    resume: actions.canResume,
    close: actions.canClose,
    archive: actions.canArchive,
  }[transition];
}

// Formulaire de l'entreprise.

export interface CompanyForm {
  name: string;
  sector: LabelledRef | null;
  city: (LabelledRef & { regionId: string }) | null;
  sizeRange: CompanySize | null;
  description: string;
  websiteUrl: string;
  /** Une adresse par ligne. */
  socialUrls: string;
  firstName: string;
  lastName: string;
  jobTitle: string;
  professionalEmail: string;
  professionalPhone: string;
}

export type CompanyField = keyof CompanyForm;
export type FormErrorKey =
  | "recruiter.form.required"
  | "recruiter.form.tooLong"
  | "recruiter.form.httpsUrl"
  | "recruiter.form.email"
  | "recruiter.form.phone"
  | "recruiter.form.experience"
  | "recruiter.form.date"
  | "recruiter.form.pastDate";

export function companyFormFromCompany(company: Company | null): CompanyForm {
  return {
    name: company?.name ?? "",
    sector: company?.sector ?? null,
    city: company?.city ?? null,
    sizeRange: company?.sizeRange ?? null,
    description: company?.description ?? "",
    websiteUrl: company?.websiteUrl ?? "",
    socialUrls: company?.socialUrls.join("\n") ?? "",
    firstName: company?.representative.firstName ?? "",
    lastName: company?.representative.lastName ?? "",
    jobTitle: company?.representative.jobTitle ?? "",
    professionalEmail: company?.representative.professionalEmail ?? "",
    professionalPhone: company?.representative.professionalPhone ?? "",
  };
}

const HTTPS = /^https:\/\/\S+$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Numéro international (+…) ou marocain national (05, 06, 07) ; l'API le normalise. */
const PHONE = /^(\+[1-9]\d{7,14}|0[5-7]\d{8})$/;

function socialList(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** Contrôles avant envoi (l'API revérifie tout). */
export function validateCompanyForm(
  form: CompanyForm,
): Partial<Record<CompanyField, FormErrorKey>> {
  const errors: Partial<Record<CompanyField, FormErrorKey>> = {};
  const required = (field: CompanyField, value: string, max: number) => {
    if (value.trim() === "") errors[field] = "recruiter.form.required";
    else if (value.trim().length > max) errors[field] = "recruiter.form.tooLong";
  };
  required("name", form.name, 150);
  required("description", form.description, 3000);
  required("firstName", form.firstName, 100);
  required("lastName", form.lastName, 100);
  required("jobTitle", form.jobTitle, 100);
  if (form.sector === null) errors.sector = "recruiter.form.required";
  if (form.city === null) errors.city = "recruiter.form.required";
  if (!EMAIL.test(form.professionalEmail.trim())) errors.professionalEmail = "recruiter.form.email";
  if (!PHONE.test(form.professionalPhone.replace(/[\s.\-()]/g, ""))) {
    errors.professionalPhone = "recruiter.form.phone";
  }
  if (form.websiteUrl.trim() !== "" && !HTTPS.test(form.websiteUrl.trim())) {
    errors.websiteUrl = "recruiter.form.httpsUrl";
  }
  const social = socialList(form.socialUrls);
  if (social.length > 5 || social.some((url) => !HTTPS.test(url))) {
    errors.socialUrls = "recruiter.form.httpsUrl";
  }
  return errors;
}

export function toCompanyInput(form: CompanyForm): CompanyInput {
  return {
    name: form.name.trim(),
    sectorId: form.sector?.id ?? "",
    cityId: form.city?.id ?? "",
    sizeRange: form.sizeRange,
    description: form.description.trim(),
    websiteUrl: form.websiteUrl.trim() === "" ? null : form.websiteUrl.trim(),
    socialUrls: [...new Set(socialList(form.socialUrls))],
    representative: {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      jobTitle: form.jobTitle.trim(),
      professionalEmail: form.professionalEmail.trim(),
      professionalPhone: form.professionalPhone.replace(/[\s.\-()]/g, ""),
    },
  };
}

// Formulaire d'une offre.

export interface JobForm {
  title: string;
  description: string;
  missions: string;
  occupation: LabelledRef | null;
  sector: LabelledRef | null;
  city: (LabelledRef & { regionId: string }) | null;
  contractTypeId: string | null;
  /** Années d'expérience minimales (texte saisi) ; vide : non précisé. */
  experience: string;
  remotePossible: boolean;
  requiresMobility: boolean;
  /** Date limite `AAAA-MM-JJ` ; vide : aucune. */
  closesAt: string;
  /** Date de prise de poste `AAAA-MM-JJ` ; vide : non précisée (critère « Disponibilité » du §8). */
  startDate: string;
  /** Niveau de formation minimal ; `null` : non précisé (critère « Langues et formation » du §8). */
  educationLevelId: string | null;
  skills: { skill: LabelledRef; required: boolean }[];
  languages: { language: LabelledRef; minLevel: LanguageLevel | null; required: boolean }[];
}

export type JobField = keyof JobForm;

/** Date locale `AAAA-MM-JJ` d'un instant ISO (date limite affichée). */
export function localDate(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function jobFormFromJob(job: RecruiterJob | null): JobForm {
  return {
    title: job?.title ?? "",
    description: job?.description ?? "",
    missions: job?.missions ?? "",
    occupation: job?.occupation ?? null,
    sector: job?.sector ?? null,
    city: job?.city ?? null,
    contractTypeId: job?.contractType?.id ?? null,
    experience:
      job?.minExperienceYears === null || job === null ? "" : String(job.minExperienceYears),
    remotePossible: job?.remotePossible ?? false,
    requiresMobility: job?.requiresMobility ?? false,
    closesAt: job?.closesAt === null || job === null ? "" : localDate(job.closesAt),
    startDate: job?.startDate ?? "",
    educationLevelId: job?.educationLevel?.id ?? null,
    skills: (job?.skills ?? []).map(({ required, ...skill }) => ({ skill, required })),
    languages: (job?.languages ?? []).map(({ required, minLevel, ...language }) => ({
      language,
      minLevel,
      required,
    })),
  };
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Contrôles avant envoi ; `today` : date locale du jour `AAAA-MM-JJ`. */
export function validateJobForm(
  form: JobForm,
  today: string,
): Partial<Record<JobField, FormErrorKey>> {
  const errors: Partial<Record<JobField, FormErrorKey>> = {};
  if (form.title.trim() === "") errors.title = "recruiter.form.required";
  else if (form.title.trim().length > 120) errors.title = "recruiter.form.tooLong";
  if (form.description.trim() === "") errors.description = "recruiter.form.required";
  else if (form.description.trim().length > 5000) errors.description = "recruiter.form.tooLong";
  if (form.missions.trim().length > 5000) errors.missions = "recruiter.form.tooLong";
  const experience = form.experience.trim();
  if (experience !== "" && (!/^\d{1,2}$/.test(experience) || Number(experience) > 50)) {
    errors.experience = "recruiter.form.experience";
  }
  const closesAt = form.closesAt.trim();
  if (closesAt !== "") {
    if (!validDate(closesAt)) errors.closesAt = "recruiter.form.date";
    else if (closesAt < today) errors.closesAt = "recruiter.form.pastDate";
  }
  // Prise de poste : date réelle (une date passée reste permise : poste à pourvoir dès que possible).
  const startDate = form.startDate.trim();
  if (startDate !== "" && !validDate(startDate)) errors.startDate = "recruiter.form.date";
  return errors;
}

/** Corps envoyé ; la date limite est la fin de la journée choisie (heure locale). */
export function toJobInput(form: JobForm): JobOfferInput {
  const closesAt = form.closesAt.trim();
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    missions: form.missions.trim() === "" ? null : form.missions.trim(),
    occupationId: form.occupation?.id ?? null,
    sectorId: form.sector?.id ?? null,
    cityId: form.city?.id ?? null,
    contractTypeId: form.contractTypeId,
    minExperienceYears: form.experience.trim() === "" ? null : Number(form.experience.trim()),
    remotePossible: form.remotePossible,
    requiresMobility: form.requiresMobility,
    closesAt: closesAt === "" ? null : new Date(`${closesAt}T23:59:59`).toISOString(),
    // Toujours envoyés (l'application gère ces champs) : vide ou non précisé → `null`.
    startDate: form.startDate.trim() === "" ? null : form.startDate.trim(),
    educationLevelId: form.educationLevelId,
    skills: form.skills.map((item) => ({ skillId: item.skill.id, required: item.required })),
    languages: form.languages.map((item) => ({
      languageId: item.language.id,
      minLevel: item.minLevel,
      required: item.required,
    })),
  };
}

/**
 * Changements faits dans l'espace recruteur (offre créée ou modifiée, statut, candidature traitée) : les listes
 * déjà chargées se rechargent au retour UNIQUEMENT si quelque chose a changé.
 */
let changes = 0;
export function markRecruiterChanged(): void {
  changes += 1;
}
export function recruiterChangeVersion(): number {
  return changes;
}
