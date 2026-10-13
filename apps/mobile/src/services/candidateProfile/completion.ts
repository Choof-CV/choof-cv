import type { CandidateProfile } from "./types.ts";

/** Éléments du profil pris en compte par l'indicateur de complétion (CDC §6.1 « compléter progressivement »). */
export const COMPLETION_ITEMS = [
  "headline",
  "city",
  "availability",
  "workTypes",
  "video",
  "photo",
  "experiences",
  "educations",
  "skills",
  "languages",
  "cv",
] as const;
export type CompletionItem = (typeof COMPLETION_ITEMS)[number];

/** Éléments facultatifs du CDC (§6.2 : photo facultative, CV PDF facultatif) : signalés comme tels. */
export const OPTIONAL_COMPLETION_ITEMS: ReadonlySet<CompletionItem> = new Set(["photo", "cv"]);

/**
 * Données connues à l'écran. `undefined` : pas encore chargé (l'élément n'entre pas dans le calcul, pour ne
 * jamais afficher une progression fausse) ; `videoPublished` : un CV vidéo publié existe.
 */
export interface CompletionInput {
  profile: CandidateProfile | null;
  videoPublished?: boolean;
  photo?: boolean;
  cv?: boolean;
  counts: Partial<Record<"experiences" | "educations" | "skills" | "languages", number>>;
}

export interface Completion {
  /** Part des éléments renseignés parmi les éléments connus (0 à 1). */
  value: number;
  /** Éléments connus et encore manquants, dans l'ordre d'affichage. */
  missing: CompletionItem[];
}

/** Date « AAAA-MM-JJ » affichée « JJ/MM/AAAA » ; texte d'origine si le format est inattendu. */
export function formatProfileDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match === null ? value : `${match[3] ?? ""}/${match[2] ?? ""}/${match[1] ?? ""}`;
}

/** Progression du profil : sans profil enregistré, rien n'est complété. */
export function profileCompletion(input: CompletionInput): Completion {
  const { profile, counts } = input;
  if (profile === null) return { value: 0, missing: [] };
  const known: Partial<Record<CompletionItem, boolean>> = {
    headline: profile.headline !== null && profile.headline.trim() !== "",
    city: profile.city !== null,
    availability: profile.availability !== null,
    workTypes: profile.workTypes.length > 0,
    video: input.videoPublished,
    photo: input.photo,
    experiences: counts.experiences === undefined ? undefined : counts.experiences > 0,
    educations: counts.educations === undefined ? undefined : counts.educations > 0,
    skills: counts.skills === undefined ? undefined : counts.skills > 0,
    languages: counts.languages === undefined ? undefined : counts.languages > 0,
    cv: input.cv,
  };
  const entries = COMPLETION_ITEMS.filter((item) => known[item] !== undefined);
  const done = entries.filter((item) => known[item] === true).length;
  return {
    value: entries.length === 0 ? 0 : done / entries.length,
    missing: entries.filter((item) => known[item] === false),
  };
}
