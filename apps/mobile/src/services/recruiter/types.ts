// Contrat de `/v1/recruiter/*` (apps/api/src/recruiter/*).
import type { Subtitles } from "../videoCv/subtitles.ts";
import type { LabelledRef } from "../candidateProfile/types.ts";
import type { ApplicationStatus, LanguageLevel } from "../jobs/types.ts";

/** Tranches d'effectif PROVISOIRES (O-040). */
export const COMPANY_SIZES = ["SIZE_1_9", "SIZE_10_49", "SIZE_50_249", "SIZE_250_PLUS"] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];
/** Vérification par l'administrateur (§7.1). */
export const VERIFICATION_STATUSES = ["PENDING", "VERIFIED", "REJECTED", "RESTRICTED"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

type CityRef = LabelledRef & { regionId: string };

export interface Company {
  id: string;
  name: string;
  sector: LabelledRef | null;
  city: CityRef | null;
  sizeRange: CompanySize | null;
  description: string | null;
  websiteUrl: string | null;
  socialUrls: string[];
  logo: { mimeType: string; width: number; height: number; updatedAt: string } | null;
  verificationStatus: VerificationStatus;
  verifiedAt: string | null;
  /** Motif d'un refus ou d'une restriction par l'administration (Lot 3.K). */
  verificationReason: string | null;
  representative: {
    firstName: string | null;
    lastName: string | null;
    jobTitle: string | null;
    professionalEmail: string | null;
    professionalPhone: string | null;
  };
  publication: { openOffers: number; unverifiedMaxOpenOffers: number | null };
  /** Le recruteur connecté est le représentant (seul à modifier la fiche et gérer l'équipe, §7.2). */
  isRepresentative?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Fiche entreprise envoyée (POST création, PUT modification) : aucun identifiant d'entreprise. */
export interface CompanyInput {
  name: string;
  sectorId: string;
  cityId: string;
  sizeRange: CompanySize | null;
  description: string;
  websiteUrl: string | null;
  socialUrls: string[];
  representative: {
    firstName: string;
    lastName: string;
    jobTitle: string;
    professionalEmail: string;
    professionalPhone: string;
  };
}

export const JOB_OFFER_STATUSES = ["DRAFT", "PUBLISHED", "PAUSED", "CLOSED", "ARCHIVED"] as const;
export type JobOfferStatus = (typeof JOB_OFFER_STATUSES)[number];
export type JobTransition = "publish" | "pause" | "resume" | "close" | "archive";

export interface RecruiterJob {
  id: string;
  status: JobOfferStatus;
  open: boolean;
  title: string;
  description: string;
  missions: string | null;
  occupation: LabelledRef | null;
  sector: LabelledRef | null;
  city: CityRef | null;
  contractType: LabelledRef | null;
  minExperienceYears: number | null;
  remotePossible: boolean;
  requiresMobility: boolean;
  closesAt: string | null;
  /** Date de prise de poste `AAAA-MM-JJ` et niveau de formation minimal (critères du §8, Lot 8). */
  startDate: string | null;
  educationLevel: LabelledRef | null;
  skills: (LabelledRef & { required: boolean })[];
  languages: (LabelledRef & { minLevel: LanguageLevel | null; required: boolean })[];
  missingForPublication: ("occupation" | "city" | "contractType")[];
  applications: { total: number; byStatus: Record<ApplicationStatus, number> };
  publishedAt: string | null;
  closedAt: string | null;
  archivedAt: string | null;
  /** Retrait par l'administration (Lot 10, §10) : offre clôturée, non republiable, motif. */
  removal: { reason: string; removedAt: string } | null;
  createdAt: string;
  updatedAt: string;
}

/** Offre envoyée (POST création, PUT modification) : ni entreprise, ni statut. */
export interface JobOfferInput {
  title: string;
  description: string;
  missions: string | null;
  occupationId: string | null;
  sectorId: string | null;
  cityId: string | null;
  contractTypeId: string | null;
  minExperienceYears: number | null;
  remotePossible: boolean;
  requiresMobility: boolean;
  closesAt: string | null;
  startDate: string | null;
  educationLevelId: string | null;
  skills: { skillId: string; required: boolean }[];
  languages: { languageId: string; minLevel: LanguageLevel | null; required: boolean }[];
}

/** Statuts que l'entreprise peut donner (jamais « envoyée » ni « retirée »). */
export const RECRUITER_STATUSES = [
  "VIEWED",
  "SHORTLISTED",
  "INTERVIEW",
  "HIRED",
  "REJECTED",
] as const;
export type RecruiterStatus = (typeof RECRUITER_STATUSES)[number];

export interface ReceivedApplication {
  id: string;
  status: ApplicationStatus;
  job: { id: string; title: string };
  /** `null` pour une candidature retirée. */
  candidate: {
    firstName: string;
    lastName: string;
    headline: string | null;
    city: CityRef | null;
  } | null;
  videoCv: { title: string; durationMs: number };
  hasCv: boolean;
  allowedStatuses: RecruiterStatus[];
  statusChangedAt: string;
  createdAt: string;
}

export interface ReceivedApplicationDetail extends ReceivedApplication {
  profile: {
    profile: {
      firstName: string;
      lastName: string;
      headline: string | null;
      city: CityRef | null;
      mobilityRegions: LabelledRef[];
      availability: "IMMEDIATE" | "FROM_DATE" | null;
      availableFrom: string | null;
      workTypes: string[];
    };
    hasPhoto: boolean;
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
    skills: LabelledRef[];
    languages: { language: LabelledRef; level: LanguageLevel }[];
  } | null;
  video: {
    title: string;
    durationMs: number;
    width: number;
    height: number;
    mimeType: string;
    /** Streaming adaptatif (HLS) disponible ; absent ou faux : lecture progressive. */
    hasStream?: boolean;
    /** Sous-titres figés avec la vidéo ; `null` ou absent : aucun. */
    subtitles?: Subtitles | null;
  };
  cv: { filename: string; sizeBytes: number } | null;
  history: {
    from: ApplicationStatus | null;
    to: ApplicationStatus;
    at: string;
    by: "CANDIDATE" | "COMPANY" | null;
  }[];
  notes: {
    id: string;
    body: string;
    author: { firstName: string | null; lastName: string | null } | null;
    mine: boolean;
    createdAt: string;
  }[];
}
