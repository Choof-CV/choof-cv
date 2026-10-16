// Contrat de `/v1/candidate/{jobs,favorites,applications}` (apps/api/src/candidate-jobs/*).
import type { LabelledRef } from "../candidateProfile/types.ts";

/** Statuts de candidature du CDC §6.4 : envoyée, consultée, présélectionnée, entretien, retenue, refusée, retirée. */
export const APPLICATION_STATUSES = [
  "SENT",
  "VIEWED",
  "SHORTLISTED",
  "INTERVIEW",
  "HIRED",
  "REJECTED",
  "WITHDRAWN",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** Disponibilité d'une offre : ouverte, en pause, ou clôturée (clôturée, archivée, date limite passée). */
export const JOB_AVAILABILITIES = ["OPEN", "PAUSED", "CLOSED"] as const;
export type JobAvailability = (typeof JOB_AVAILABILITIES)[number];

/** Niveaux de langue (échelle PROVISOIRE du Lot 3.C). */
export type LanguageLevel = "BASIC" | "INTERMEDIATE" | "FLUENT" | "NATIVE";

export interface JobSummary {
  id: string;
  title: string;
  company: { id: string; name: string };
  city: (LabelledRef & { regionId: string }) | null;
  contractType: LabelledRef | null;
  /** Expérience minimale en années : 0 = débutant accepté, `null` = non précisée. */
  minExperienceYears: number | null;
  remotePossible: boolean;
  requiresMobility: boolean;
  publishedAt: string | null;
  closesAt: string | null;
  availability: JobAvailability;
  isFavorite: boolean;
  application: { id: string; status: ApplicationStatus } | null;
}

export interface JobDetail extends JobSummary {
  description: string;
  missions: string | null;
  occupation: LabelledRef | null;
  sector: LabelledRef | null;
  /** Date de prise de poste `AAAA-MM-JJ` et niveau de formation minimal (critères du §8, Lot 8). */
  startDate: string | null;
  educationLevel: LabelledRef | null;
  skills: (LabelledRef & { required: boolean })[];
  languages: (LabelledRef & { minLevel: LanguageLevel | null; required: boolean })[];
}

/** Page d'une liste (pagination par curseur opaque). */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Favorite {
  job: JobSummary;
  favoritedAt: string;
}

export interface Application {
  id: string;
  status: ApplicationStatus;
  job: JobSummary;
  /** CV vidéo envoyé (figé) ; `id` nul si le CV vidéo d'origine a été supprimé depuis. */
  videoCv: { id: string | null; title: string; durationMs: number };
  cv: { filename: string; sizeBytes: number } | null;
  canWithdraw: boolean;
  statusChangedAt: string;
  withdrawnAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationDetail extends Application {
  history: { from: ApplicationStatus | null; to: ApplicationStatus; at: string }[];
}

/** Critères de recherche (CDC §6.4 : mot-clé, métier, ville, contrat, expérience ; télétravail). */
export interface JobFilters {
  q: string;
  occupation: LabelledRef | null;
  city: (LabelledRef & { regionId: string }) | null;
  contractTypeId: string | null;
  maxExperienceYears: number | null;
  remoteOnly: boolean;
}

/** Candidature envoyée : l'offre, le CV vidéo choisi, le CV PDF joint ou non. Aucun identifiant de candidat. */
export interface ApplicationInput {
  jobOfferId: string;
  videoCvId: string;
  attachCv: boolean;
}
