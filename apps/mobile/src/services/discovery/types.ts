// Contrat de `/v1/recruiter/candidates` et `/v1/recruiter/candidate-favorites`
// (apps/api/src/recruiter/recruiter-discovery.*).
import type { LabelledRef, WorkType } from "../candidateProfile/types.ts";
import type { LanguageLevel } from "../jobs/types.ts";

type CityRef = LabelledRef & { regionId: string };

/** Candidat du fil : désigné par l'identifiant de son CV vidéo publié ; jamais de coordonnées. */
export interface DiscoveryCandidate {
  id: string;
  video: {
    title: string;
    durationMs: number;
    width: number;
    height: number;
    /** Streaming adaptatif (HLS) disponible ; absent ou faux : lecture progressive. */
    hasStream?: boolean;
    /** Sous-titres saisis par le candidat (lecture : `subtitles`). */
    hasSubtitles?: boolean;
    occupation: LabelledRef | null;
    skills: LabelledRef[];
    publishedAt: string;
  };
  candidate: {
    firstName: string;
    lastName: string;
    headline: string | null;
    city: CityRef | null;
    mobilityRegions: LabelledRef[];
    availability: "IMMEDIATE" | "FROM_DATE" | null;
    availableFrom: string | null;
    workTypes: WorkType[];
    experienceYears: number;
    skills: LabelledRef[];
    languages: { language: LabelledRef; level: LanguageLevel }[];
    hasPhoto: boolean;
  };
  isFavorite: boolean;
}

export interface DiscoveryCandidateDetail extends DiscoveryCandidate {
  experiences: {
    jobTitle: string;
    companyName: string | null;
    startMonth: string;
    endMonth: string | null;
    isCurrent: boolean;
    description: string | null;
  }[];
  educations: {
    kind: string;
    title: string;
    institution: string | null;
    educationLevel: LabelledRef | null;
    startYear: number | null;
    endYear: number | null;
  }[];
}

export interface CandidateFavorite {
  candidate: DiscoveryCandidate;
  favoritedAt: string;
}

/** Profil ignoré par le recruteur (§7.2 « ignorer », Lot 10). */
export interface DismissedCandidate {
  candidate: DiscoveryCandidate;
  dismissedAt: string;
}

/** Choix d'expérience proposés : débutant (0 an), ou au moins N années. */
export const EXPERIENCE_FILTERS = ["beginner", "1", "3", "5", "10"] as const;
export type ExperienceFilter = (typeof EXPERIENCE_FILTERS)[number];

/** Critères du fil (CDC §7.3, champs disponibles dans le profil candidat). */
export interface DiscoveryFilters {
  /** Explicitly include recently viewed profiles; visibility remains enforced by the API. */
  includeSeen?: boolean;
  sectorId?: string | null;
  responsibilityLevelId?: string | null;
  educationDomainId?: string | null;
  remoteWork?: boolean | null;
  contractTypeId?: string | null;
  educationQuery?: string;
  certificationQuery?: string;
  q: string;
  occupation: LabelledRef | null;
  /** Toutes exigées ; 5 au plus. */
  skills: LabelledRef[];
  city: CityRef | null;
  region: LabelledRef | null;
  experience: ExperienceFilter | null;
  immediateOnly: boolean;
  /** Disponible au plus tard à cette date `AAAA-MM-JJ` (vide : indifférent). */
  availableBy: string;
  workType: WorkType | null;
  language: LabelledRef | null;
  languageMinLevel: LanguageLevel | null;
  educationLevelId: string | null;
}
