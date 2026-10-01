// Contrat de `/v1/candidate/{experiences,educations,skills,languages}`
// (apps/api/src/candidate-profile/candidate-sections.schemas.ts).
import type { LabelledRef } from "../candidateProfile/types.ts";

export const EDUCATION_KINDS = ["DEGREE", "CERTIFICATION"] as const;
export type EducationKind = (typeof EDUCATION_KINDS)[number];

/**
 * Niveau déclaré d'une langue : DÉCISION PROVISOIRE de représentation, non imposée par le CDC (à confirmer ;
 * changement d'échelle : docs/database/candidate-profile.md). Même liste que l'API.
 */
export const LANGUAGE_LEVELS = ["BASIC", "INTERMEDIATE", "FLUENT", "NATIVE"] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

export interface Experience {
  id: string;
  jobTitle: string;
  companyName: string | null;
  /** `AAAA-MM`. */
  startMonth: string;
  endMonth: string | null;
  isCurrent: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Education {
  id: string;
  kind: EducationKind;
  title: string;
  institution: string | null;
  educationLevel: LabelledRef | null;
  startYear: number | null;
  endYear: number | null;
  createdAt: string;
  updatedAt: string;
}

export type CandidateSkill = LabelledRef;

export const SKILL_PROPOSAL_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type SkillProposalStatus = (typeof SKILL_PROPOSAL_STATUSES)[number];

/** Compétence proposée par le candidat (absente du catalogue) : jamais un tag officiel du profil. */
export interface SkillProposal {
  id: string;
  label: string;
  status: SkillProposalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateLanguage {
  language: LabelledRef;
  level: LanguageLevel;
  createdAt: string;
  updatedAt: string;
}

// Corps des requêtes : aucun identifiant de propriétaire, c'est la session qui fait foi.

export interface ExperienceInput {
  jobTitle: string;
  companyName: string | null;
  startMonth: string;
  endMonth: string | null;
  isCurrent: boolean;
  description: string | null;
}

export interface EducationInput {
  kind: EducationKind;
  title: string;
  institution: string | null;
  educationLevelId: string | null;
  startYear: number | null;
  endYear: number | null;
}
