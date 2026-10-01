import type { ApiError } from "../api/types.ts";
import type { VideoCv } from "../videoCv/types.ts";
import type {
  Application,
  ApplicationInput,
  ApplicationStatus,
  JobFilters,
  JobSummary,
  Page,
} from "./types.ts";

/** Clés i18n des erreurs (catalogue `jobs.errors.*`). */
export type JobsErrorKey =
  | "jobs.errors.notFound"
  | "jobs.errors.profileRequired"
  | "jobs.errors.jobUnavailable"
  | "jobs.errors.alreadyApplied"
  | "jobs.errors.withdrawn"
  | "jobs.errors.videoNotFound"
  | "jobs.errors.videoNotPublished"
  | "jobs.errors.cvMissing"
  | "jobs.errors.notWithdrawable"
  | "jobs.errors.invalidRequest"
  | "jobs.errors.sessionExpired"
  | "jobs.errors.network"
  | "jobs.errors.timeout"
  | "jobs.errors.config"
  | "jobs.errors.unexpected";

export interface JobsErrorView {
  key: JobsErrorKey;
  /** La session n'est plus valide : l'application doit ramener à la connexion. */
  sessionExpired: boolean;
}

/** Erreur du client API → message (codes stables de l'API uniquement, jamais son texte). */
export function describeJobsError(error: ApiError): JobsErrorView {
  const view = (key: JobsErrorKey, sessionExpired = false): JobsErrorView => ({
    key,
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("jobs.errors.network");
    case "timeout":
      return view("jobs.errors.timeout");
    case "config":
      return view("jobs.errors.config");
    case "parse":
      return view("jobs.errors.unexpected");
    case "http":
      break;
  }
  const issue = error.problem?.errors?.[0];
  switch (error.status) {
    case 401:
      return view("jobs.errors.sessionExpired", true);
    case 404:
      return view("jobs.errors.notFound");
    case 409:
      if (issue?.path === "profile") return view("jobs.errors.profileRequired");
      switch (issue?.code) {
        case "job_unavailable":
          return view("jobs.errors.jobUnavailable");
        case "already_applied":
          return view("jobs.errors.alreadyApplied");
        case "withdrawn":
          return view("jobs.errors.withdrawn");
        case "not_published":
          return view("jobs.errors.videoNotPublished");
        case "cv_missing":
          return view("jobs.errors.cvMissing");
        case "not_withdrawable":
          return view("jobs.errors.notWithdrawable");
        default:
          return view("jobs.errors.unexpected");
      }
    case 400:
      if (issue?.path === "videoCvId") return view("jobs.errors.videoNotFound");
      if (issue?.path === "jobOfferId") return view("jobs.errors.notFound");
      return view("jobs.errors.invalidRequest");
    default:
      return view("jobs.errors.unexpected");
  }
}

export const EMPTY_FILTERS: JobFilters = {
  q: "",
  occupation: null,
  city: null,
  contractTypeId: null,
  maxExperienceYears: null,
  remoteOnly: false,
};

/** Choix proposés pour le filtre d'expérience (au plus N années exigées ; 0 : débutant). */
export const EXPERIENCE_CHOICES = [0, 1, 2, 5, 10] as const;

/** Nombre de critères actifs (hors mot-clé), affiché sur le bouton des filtres. */
export function activeFilterCount(filters: JobFilters): number {
  return [
    filters.occupation !== null,
    filters.city !== null,
    filters.contractTypeId !== null,
    filters.maxExperienceYears !== null,
    filters.remoteOnly,
  ].filter(Boolean).length;
}

/**
 * Ajoute une page à une liste déjà affichée, sans doublon (un élément déjà présent n'est pas répété) ; la
 * page suivante est celle de la dernière page reçue.
 */
export function appendPage<T>(
  current: Page<T>,
  next: Page<T>,
  keyOf: (item: T) => string,
): Page<T> {
  const seen = new Set(current.items.map(keyOf));
  return {
    items: [...current.items, ...next.items.filter((item) => !seen.has(keyOf(item)))],
    nextCursor: next.nextCursor,
  };
}

/** Une candidature est possible : offre ouverte, pas encore de candidature du candidat. */
export function canApply(job: Pick<JobSummary, "availability" | "application">): boolean {
  return job.availability === "OPEN" && job.application === null;
}

/** CV vidéo utilisables pour une candidature : ceux du candidat, publiés (règle de l'API). */
export function eligibleVideoCvs(items: readonly VideoCv[]): VideoCv[] {
  return items.filter((item) => item.status === "PUBLISHED" && item.title !== null);
}

/** Étapes de la candidature avant envoi : profil utilisé, CV vidéo, CV PDF, résumé (puis confirmation). */
export const APPLY_STEPS = ["profile", "video", "cv", "summary"] as const;
export type ApplyStep = (typeof APPLY_STEPS)[number];

export interface ApplyDraft {
  profileReady: boolean;
  videoCvId: string | null;
  attachCv: boolean;
}

/** L'étape est complète : profil existant, CV vidéo choisi ; le CV PDF est facultatif. */
export function stepComplete(step: ApplyStep, draft: ApplyDraft): boolean {
  switch (step) {
    case "profile":
      return draft.profileReady;
    case "video":
      return draft.videoCvId !== null;
    case "cv":
      return true;
    case "summary":
      return draft.profileReady && draft.videoCvId !== null;
  }
}

/** Corps de la candidature, ou `null` si une étape obligatoire manque. */
export function applicationInput(jobOfferId: string, draft: ApplyDraft): ApplicationInput | null {
  if (!draft.profileReady || draft.videoCvId === null) return null;
  return { jobOfferId, videoCvId: draft.videoCvId, attachCv: draft.attachCv };
}

/** Candidatures encore en cours (sans décision finale ni retrait). */
export function isActiveApplication(status: ApplicationStatus): boolean {
  return status !== "HIRED" && status !== "REJECTED" && status !== "WITHDRAWN";
}

/** Retrait proposé seulement quand l'API l'autorise (tant qu'aucune décision finale n'est prise). */
export function canWithdrawApplication(application: Pick<Application, "canWithdraw">): boolean {
  return application.canWithdraw;
}

/** Date courte « JJ/MM/AAAA » (heure locale de l'appareil). */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${String(date.getFullYear())}`;
}

/**
 * Suivi des changements (favori, candidature, retrait) faits depuis un autre écran : les listes déjà
 * chargées se rechargent au retour UNIQUEMENT si quelque chose a changé, sans requête répétée sinon.
 */
let changes = 0;
export function markJobsChanged(): void {
  changes += 1;
}
export function jobsChangeVersion(): number {
  return changes;
}
