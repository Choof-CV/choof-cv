import type {
  Availability,
  CandidateProfile,
  CandidateProfileInput,
  LabelledRef,
  Visibility,
  WorkType,
} from "./types.ts";

/** État du formulaire (saisies brutes) ; converti en corps d'API par `toProfileInput`. */
export interface ProfileForm {
  firstName: string;
  lastName: string;
  headline: string;
  city: (LabelledRef & { regionId: string }) | null;
  mobilityRegionIds: string[];
  availability: Availability | null;
  availableFrom: string;
  workTypes: WorkType[];
  visibility: Visibility | null;
}

export type ProfileField =
  | "firstName"
  | "lastName"
  | "headline"
  | "cityId"
  | "mobilityRegionIds"
  | "availableFrom"
  | "workTypes"
  | "visibility";

/** Clés i18n des erreurs du profil (catalogue `profile.errors.*`). */
export type ProfileErrorKey =
  | "profile.errors.nameRequired"
  | "profile.errors.nameTooLong"
  | "profile.errors.textInvalid"
  | "profile.errors.headlineTooLong"
  | "profile.errors.cityUnavailable"
  | "profile.errors.regionUnavailable"
  | "profile.errors.dateRequired"
  | "profile.errors.dateInvalid"
  | "profile.errors.dateInPast"
  | "profile.errors.visibilityRequired"
  | "profile.errors.invalidForm"
  | "profile.errors.sessionExpired"
  | "profile.errors.network"
  | "profile.errors.timeout"
  | "profile.errors.unavailable"
  | "profile.errors.config"
  | "profile.errors.unexpected";

export type FieldErrors = Partial<Record<ProfileField, ProfileErrorKey>>;

export const EMPTY_FORM: ProfileForm = {
  firstName: "",
  lastName: "",
  headline: "",
  city: null,
  mobilityRegionIds: [],
  availability: null,
  availableFrom: "",
  workTypes: [],
  visibility: null,
};

export function formFromProfile(profile: CandidateProfile | null): ProfileForm {
  if (profile === null) {
    return EMPTY_FORM;
  }
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    headline: profile.headline ?? "",
    city: profile.city,
    mobilityRegionIds: profile.mobilityRegions.map((region) => region.id),
    availability: profile.availability,
    availableFrom: profile.availableFrom ?? "",
    workTypes: profile.workTypes,
    visibility: profile.visibility,
  };
}

const CONTROL = /\p{Cc}/u;

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Contrôles locaux, identiques à ceux de l'API (qui revalide tout). `today` : `AAAA-MM-JJ` (UTC). */
export function validateProfileForm(form: ProfileForm, today: string): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of ["firstName", "lastName"] as const) {
    const value = form[field].trim();
    if (value === "") errors[field] = "profile.errors.nameRequired";
    else if (value.length > 100) errors[field] = "profile.errors.nameTooLong";
    else if (CONTROL.test(value)) errors[field] = "profile.errors.textInvalid";
  }
  const headline = form.headline.trim();
  if (headline.length > 120) errors.headline = "profile.errors.headlineTooLong";
  else if (CONTROL.test(headline)) errors.headline = "profile.errors.textInvalid";
  if (form.availability === "FROM_DATE") {
    const date = form.availableFrom.trim();
    if (date === "") errors.availableFrom = "profile.errors.dateRequired";
    else if (!isCalendarDate(date)) errors.availableFrom = "profile.errors.dateInvalid";
    else if (date < today) errors.availableFrom = "profile.errors.dateInPast";
  }
  if (form.visibility === null) errors.visibility = "profile.errors.visibilityRequired";
  return errors;
}

/** Corps du PUT : textes nettoyés, champs vides → null, date seulement pour « à partir de ». */
export function toProfileInput(
  form: ProfileForm & { visibility: Visibility },
): CandidateProfileInput {
  const headline = form.headline.trim();
  return {
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    headline: headline === "" ? null : headline,
    cityId: form.city?.id ?? null,
    mobilityRegionIds: form.mobilityRegionIds,
    availability: form.availability,
    availableFrom: form.availability === "FROM_DATE" ? form.availableFrom.trim() : null,
    workTypes: form.workTypes,
    visibility: form.visibility,
  };
}
