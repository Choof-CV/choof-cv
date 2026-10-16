// Contrat de `/v1/candidate/profile` (apps/api/src/candidate-profile/candidate-profile.schemas.ts).

export const VISIBILITIES = ["VISIBLE", "HIDDEN", "ON_APPLICATION_ONLY"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const AVAILABILITIES = ["IMMEDIATE", "FROM_DATE"] as const;
export type Availability = (typeof AVAILABILITIES)[number];

export const WORK_TYPES = ["FULL_TIME", "PART_TIME", "INTERNSHIP", "MISSION"] as const;
export type WorkType = (typeof WORK_TYPES)[number];

export interface LabelledRef {
  id: string;
  code: string;
  labelFr: string;
  labelAr: string;
}

export interface CandidateProfile {
  firstName: string;
  lastName: string;
  headline: string | null;
  city: (LabelledRef & { regionId: string }) | null;
  mobilityRegions: LabelledRef[];
  availability: Availability | null;
  availableFrom: string | null;
  workTypes: WorkType[];
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
}

/** Corps du PUT (remplacement complet). Aucun identifiant de propriétaire : c'est la session qui fait foi. */
export interface CandidateProfileInput {
  firstName: string;
  lastName: string;
  headline: string | null;
  cityId: string | null;
  mobilityRegionIds: string[];
  availability: Availability | null;
  availableFrom: string | null;
  workTypes: WorkType[];
  visibility: Visibility;
}
