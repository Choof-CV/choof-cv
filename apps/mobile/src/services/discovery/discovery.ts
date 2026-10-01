import { PAGE_SIZE } from "../jobs/jobsApi.ts";
import type { DiscoveryCandidate, DiscoveryFilters } from "./types.ts";

export const EMPTY_DISCOVERY_FILTERS: DiscoveryFilters = {
  q: "",
  occupation: null,
  skills: [],
  city: null,
  region: null,
  experience: null,
  immediateOnly: false,
  availableBy: "",
  workType: null,
  language: null,
  languageMinLevel: null,
  educationLevelId: null,
};

/** Compétences exigées au plus (même limite que l'API). */
export const MAX_SKILL_FILTERS = 5;

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Paramètres de recherche : critères renseignés seulement ; mot-clé de 2 caractères au moins, date valide,
 * niveau de langue seulement avec une langue.
 */
export function discoveryParams(filters: DiscoveryFilters, cursor?: string | null) {
  const q = filters.q.trim();
  const experience = filters.experience;
  const availableBy = filters.availableBy.trim();
  return {
    q: q.length >= 2 ? q : undefined,
    occupationId: filters.occupation?.id,
    skillIds:
      filters.skills.length === 0
        ? undefined
        : filters.skills
            .slice(0, MAX_SKILL_FILTERS)
            .map((skill) => skill.id)
            .join(","),
    cityId: filters.city?.id,
    regionId: filters.region?.id,
    minExperienceYears:
      experience === null || experience === "beginner" ? undefined : Number(experience),
    maxExperienceYears: experience === "beginner" ? 0 : undefined,
    immediateOnly: filters.immediateOnly ? true : undefined,
    availableBy: availableBy !== "" && validDate(availableBy) ? availableBy : undefined,
    workType: filters.workType ?? undefined,
    languageId: filters.language?.id,
    languageMinLevel:
      filters.language === null ? undefined : (filters.languageMinLevel ?? undefined),
    educationLevelId: filters.educationLevelId ?? undefined,
    cursor: cursor ?? undefined,
    limit: PAGE_SIZE,
  };
}

/** Nombre de critères actifs (hors mot-clé), affiché sur le bouton des filtres. */
export function activeDiscoveryFilterCount(filters: DiscoveryFilters): number {
  return [
    filters.occupation !== null,
    filters.skills.length > 0,
    filters.city !== null,
    filters.region !== null,
    filters.experience !== null,
    filters.immediateOnly,
    filters.availableBy.trim() !== "",
    filters.workType !== null,
    filters.language !== null,
    filters.educationLevelId !== null,
  ].filter(Boolean).length;
}

/** Date de disponibilité saisie : vide ou date réelle `AAAA-MM-JJ`. */
export function availableByError(value: string): boolean {
  const trimmed = value.trim();
  return trimmed !== "" && !validDate(trimmed);
}

/**
 * Fil vertical : seule la vidéo à l'écran est lue ; la suivante est préparée (préchargement maîtrisé, CDC §12.2),
 * les autres ne chargent rien.
 */
export function videoState(index: number, activeIndex: number): "play" | "preload" | "idle" {
  if (index === activeIndex) return "play";
  if (index === activeIndex + 1) return "preload";
  return "idle";
}

/** Informations principales affichées sur la vidéo (§7.2) : métier, compétences principales (3 au plus). */
export function mainSkills(
  item: DiscoveryCandidate,
  max = 3,
): DiscoveryCandidate["video"]["skills"] {
  const seen = new Set<string>();
  const skills: DiscoveryCandidate["video"]["skills"] = [];
  for (const skill of [...item.video.skills, ...item.candidate.skills]) {
    if (seen.has(skill.id)) continue;
    seen.add(skill.id);
    skills.push(skill);
    if (skills.length === max) break;
  }
  return skills;
}

/** Met à jour l'état « favori » d'un candidat dans une liste déjà affichée (après l'action de l'API). */
export function withFavorite<T extends { id: string; isFavorite: boolean }>(
  items: readonly T[],
  id: string,
  isFavorite: boolean,
): T[] {
  return items.map((item) => (item.id === id ? { ...item, isFavorite } : item));
}
