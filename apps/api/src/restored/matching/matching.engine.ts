// Score de correspondance candidat ↔ offre (CDC §8, Lot 8) : explicable, fondé sur des critères structurés, sans
// intelligence artificielle ni prédiction. Fonction PURE : mêmes entrées → même résultat (aucune horloge, aucun
// hasard, aucun accès à la base). Les entrées ne contiennent AUCUNE donnée sensible (§8, §11) : ni nom, ni photo,
// ni vidéo, ni sexe, âge, origine, situation familiale, handicap ou religion — ces données n'existent pas dans les
// caractéristiques lues (`CandidateFeatures`) et ne peuvent donc pas alimenter le score.

/** Version des règles : conservée avec chaque score (audit). À incrémenter à toute modification des règles. */
export const MATCHING_ENGINE_VERSION = 2;

/** Critères du §8, dans l'ordre du CDC. */
export const CRITERIA = [
  "skills",
  "occupation",
  "location",
  "experience",
  "availability",
  "languagesEducation",
] as const;
export type Criterion = (typeof CRITERIA)[number];

/** Pondérations en points (entiers, somme 100) : administrables (`matching_weights`). */
export type MatchingWeights = Readonly<Record<Criterion, number>>;

/** Pondération initiale du CDC §8. */
export const CDC_WEIGHTS: MatchingWeights = {
  skills: 30,
  occupation: 20,
  location: 15,
  experience: 15,
  availability: 10,
  languagesEducation: 10,
};

/**
 * Règle des données manquantes (choix de l'utilisateur du 04/10/2026, O-049, valeurs provisoires) : critère non
 * précisé par l'offre → moitié des points (neutre) ; critère précisé mais absent du profil → 0.
 */
export const NOT_SPECIFIED_RATIO = 0.5;

/** Échelle des niveaux de langue (provisoire, Lot 3.C). */
export const LANGUAGE_LEVELS = ["BASIC", "INTERMEDIATE", "FLUENT", "NATIVE"] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

/** Seuils de localisation (provisoires, O-049) : distance à vol d'oiseau entre villes du référentiel. */
export const NEARBY_KM = 30;
export const COMMUTE_KM = 100;
/** Retard de disponibilité toléré (jours) : moitié des points. */
export const AVAILABILITY_GRACE_DAYS = 30;

export interface Reference {
  id: string;
  labelFr: string;
  labelAr: string;
}

export interface Place {
  cityId: string;
  regionId: string;
  latitude: number;
  longitude: number;
}

/** Ce que le score lit du candidat : critères professionnels déclarés uniquement. */
export interface CandidateFeatures {
  sectorId?: string | null;
  /** Compétences du profil et du CV vidéo publié. */
  skillIds: readonly string[];
  /** Métier recherché : catégorie du CV vidéo publié. */
  occupation: { id: string; parentId: string | null } | null;
  city: Place | null;
  mobilityRegionIds: readonly string[];
  /** Mois d'expérience déclarés (somme des expériences, en cours jusqu'au mois actuel). */
  experienceMonths: number;
  /** Disponibilité : immédiate, ou à partir d'une date `AAAA-MM-JJ`. */
  availability: { kind: "IMMEDIATE" } | { kind: "FROM_DATE"; date: string } | null;
  languages: readonly { id: string; level: LanguageLevel }[];
  /** Rang (ordre du référentiel `education_levels`) du plus haut diplôme déclaré. */
  educationRank: number | null;
}

/** Ce que le score lit de l'offre : critères déclarés par l'entreprise. */
export interface OfferFeatures {
  sectorId?: string | null;
  skills: readonly (Reference & { required: boolean })[];
  occupation: { id: string; parentId: string | null } | null;
  city: Place | null;
  remotePossible: boolean;
  minExperienceYears: number | null;
  /** Date de prise de poste `AAAA-MM-JJ`. */
  startDate: string | null;
  languages: readonly (Reference & { minLevel: LanguageLevel | null; required: boolean })[];
  educationLevel: (Reference & { rank: number }) | null;
}

export type ComponentStatus =
  "MATCH" | "PARTIAL" | "NO_MATCH" | "NOT_SPECIFIED" | "PROFILE_INCOMPLETE";

export interface MatchComponent {
  criterion: Criterion;
  /** Pondération appliquée (points). */
  weight: number;
  /** Part obtenue, entre 0 et 1 (4 décimales). */
  ratio: number;
  /** Points obtenus : pondération × part (2 décimales). */
  points: number;
  status: ComponentStatus;
  /** Raison stable, traduite par les clients. */
  code: string;
  details: Record<string, unknown>;
}

export interface MatchReason {
  kind: "STRENGTH" | "GAP";
  criterion: Criterion;
  code: string;
  points: number;
  /** Points non obtenus. */
  lost: number;
}

export interface MatchResult {
  /** Score total arrondi à l'entier, entre 0 et 100. */
  score: number;
  components: MatchComponent[];
  /** Raisons principales (§8 « explication et audit ») : 3 points forts et 2 écarts au plus. */
  reasons: MatchReason[];
}

interface Part {
  ratio: number;
  status: ComponentStatus;
  code: string;
  details?: Record<string, unknown>;
}

const notSpecified = (): Part => ({
  ratio: NOT_SPECIFIED_RATIO,
  status: "NOT_SPECIFIED",
  code: "NOT_SPECIFIED",
});
const incomplete = (code = "PROFILE_INCOMPLETE"): Part => ({
  ratio: 0,
  status: "PROFILE_INCOMPLETE",
  code,
});
const graded = (ratio: number): ComponentStatus =>
  ratio >= 1 ? "MATCH" : ratio <= 0 ? "NO_MATCH" : "PARTIAL";
const levelRank = (level: LanguageLevel) => LANGUAGE_LEVELS.indexOf(level);
const label = ({ id, labelFr, labelAr }: Reference): Reference => ({ id, labelFr, labelAr });

/** Compétences : obligatoires comptées double, souhaitées simple. */
export function skillsComponent(candidate: CandidateFeatures, offer: OfferFeatures): Part {
  if (offer.skills.length === 0) return notSpecified();
  if (candidate.skillIds.length === 0) return incomplete();
  const owned = new Set(candidate.skillIds);
  let total = 0;
  let matched = 0;
  const missingRequired: Reference[] = [];
  for (const skill of offer.skills) {
    const weight = skill.required ? 2 : 1;
    total += weight;
    if (owned.has(skill.id)) matched += weight;
    else if (skill.required) missingRequired.push(label(skill));
  }
  const ratio = matched / total;
  const details = {
    matched: offer.skills.filter((skill) => owned.has(skill.id)).length,
    total: offer.skills.length,
    requiredMatched: offer.skills.filter((skill) => skill.required && owned.has(skill.id)).length,
    requiredTotal: offer.skills.filter((skill) => skill.required).length,
    missingRequired: missingRequired.slice(0, 5),
  };
  const code = ratio >= 1 ? "SKILLS_ALL" : ratio > 0 ? "SKILLS_SOME" : "SKILLS_NONE";
  return { ratio, status: graded(ratio), code, details };
}

/** Métier : même métier ; famille demandée par l'offre ; même famille ; autre métier. */
export function occupationComponent(candidate: CandidateFeatures, offer: OfferFeatures): Part {
  if (offer.occupation === null) return notSpecified();
  if (candidate.occupation === null) return incomplete();
  const wanted = offer.occupation;
  const own = candidate.occupation;
  if (own.id === wanted.id || own.parentId === wanted.id) {
    return { ratio: 1, status: "MATCH", code: "OCCUPATION_SAME" };
  }
  const family = (value: { id: string; parentId: string | null }) => value.parentId ?? value.id;
  if (family(own) === family(wanted)) {
    return { ratio: 0.5, status: "PARTIAL", code: "OCCUPATION_SAME_FAMILY" };
  }
  return { ratio: 0, status: "NO_MATCH", code: "OCCUPATION_DIFFERENT" };
}

/** Distance à vol d'oiseau (km, formule de haversine), arrondie au kilomètre. */
export function distanceKm(a: Place, b: Place): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/**
 * Localisation et mobilité : télétravail possible ; même ville ; ville proche ; région de la zone de mobilité ;
 * même région ; trajet possible ; sinon éloignée. La meilleure situation compte.
 */
export function locationComponent(candidate: CandidateFeatures, offer: OfferFeatures): Part {
  if (offer.remotePossible) return { ratio: 1, status: "MATCH", code: "REMOTE_POSSIBLE" };
  if (offer.city === null) return notSpecified();
  const target = offer.city;
  const mobility = candidate.mobilityRegionIds.includes(target.regionId);
  if (candidate.city === null) {
    return mobility ? { ratio: 0.7, status: "PARTIAL", code: "MOBILITY_REGION" } : incomplete();
  }
  if (candidate.city.cityId === target.cityId) {
    return { ratio: 1, status: "MATCH", code: "SAME_CITY", details: { distanceKm: 0 } };
  }
  const km = distanceKm(candidate.city, target);
  const options: Part[] = [
    { ratio: 0, status: "NO_MATCH", code: "FAR", details: { distanceKm: km } },
  ];
  if (km <= NEARBY_KM) options.push({ ratio: 0.8, status: "PARTIAL", code: "NEARBY" });
  if (mobility) options.push({ ratio: 0.7, status: "PARTIAL", code: "MOBILITY_REGION" });
  if (candidate.city.regionId === target.regionId) {
    options.push({ ratio: 0.5, status: "PARTIAL", code: "SAME_REGION" });
  }
  if (km <= COMMUTE_KM) options.push({ ratio: 0.4, status: "PARTIAL", code: "COMMUTE_DISTANCE" });
  // Meilleure part ; à égalité, la première situation listée (ordre fixe).
  const best = options.reduce((kept, option) => (option.ratio > kept.ratio ? option : kept));
  return { ...best, details: { distanceKm: km } };
}

/** Expérience : années déclarées rapportées au minimum de l'offre (0 = débutant accepté). */
export function experienceComponent(candidate: CandidateFeatures, offer: OfferFeatures): Part {
  if (offer.minExperienceYears === null) return notSpecified();
  const years = Math.floor(candidate.experienceMonths / 12);
  const details = { years, required: offer.minExperienceYears };
  if (offer.minExperienceYears === 0) {
    return { ratio: 1, status: "MATCH", code: "BEGINNER_ACCEPTED", details };
  }
  const ratio = Math.min(1, years / offer.minExperienceYears);
  const code =
    ratio >= 1 ? "EXPERIENCE_ENOUGH" : ratio > 0 ? "EXPERIENCE_PARTIAL" : "EXPERIENCE_NONE";
  return { ratio, status: graded(ratio), code, details };
}

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Disponibilité : prise de poste possible à la date de l'offre ; retard toléré de 30 jours (moitié). */
export function availabilityComponent(candidate: CandidateFeatures, offer: OfferFeatures): Part {
  if (offer.startDate === null) return notSpecified();
  if (candidate.availability === null) return incomplete();
  if (candidate.availability.kind === "IMMEDIATE") {
    return { ratio: 1, status: "MATCH", code: "AVAILABLE_IMMEDIATELY" };
  }
  const late = days(offer.startDate, candidate.availability.date);
  const details = { availableFrom: candidate.availability.date, startDate: offer.startDate };
  if (late <= 0) return { ratio: 1, status: "MATCH", code: "AVAILABLE_IN_TIME", details };
  if (late <= AVAILABILITY_GRACE_DAYS) {
    return { ratio: 0.5, status: "PARTIAL", code: "AVAILABLE_SOON", details: { ...details, late } };
  }
  return { ratio: 0, status: "NO_MATCH", code: "AVAILABLE_LATE", details: { ...details, late } };
}

/**
 * Langues et formation (critères déclarés par l'offre) : moyenne des deux parties précisées. Langues : obligatoires
 * comptées double, niveau minimum respecté. Formation : niveau du plus haut diplôme au moins égal.
 */
export function languagesEducationComponent(
  candidate: CandidateFeatures,
  offer: OfferFeatures,
): Part {
  const parts: number[] = [];
  const details: Record<string, unknown> = {};
  if (offer.languages.length > 0) {
    const levels = new Map(candidate.languages.map((item) => [item.id, levelRank(item.level)]));
    let total = 0;
    let matched = 0;
    const missingRequired: Reference[] = [];
    for (const language of offer.languages) {
      const weight = language.required ? 2 : 1;
      total += weight;
      const own = levels.get(language.id);
      const enough =
        own !== undefined && (language.minLevel === null || own >= levelRank(language.minLevel));
      if (enough) matched += weight;
      else if (language.required) missingRequired.push(label(language));
    }
    parts.push(matched / total);
    details["languages"] = {
      matched: offer.languages.filter((language) => {
        const own = levels.get(language.id);
        return (
          own !== undefined && (language.minLevel === null || own >= levelRank(language.minLevel))
        );
      }).length,
      total: offer.languages.length,
      missingRequired: missingRequired.slice(0, 5),
    };
  }
  if (offer.educationLevel !== null) {
    const met =
      candidate.educationRank !== null && candidate.educationRank >= offer.educationLevel.rank;
    parts.push(met ? 1 : 0);
    details["education"] = { required: label(offer.educationLevel), met };
  }
  if (parts.length === 0) return notSpecified();
  if (candidate.languages.length === 0 && candidate.educationRank === null) return incomplete();
  const ratio = parts.reduce((sum, part) => sum + part, 0) / parts.length;
  const code =
    ratio >= 1
      ? "LANGUAGES_EDUCATION_MET"
      : ratio > 0
        ? "LANGUAGES_EDUCATION_PARTIAL"
        : "LANGUAGES_EDUCATION_UNMET";
  return { ratio, status: graded(ratio), code, details };
}

const RULES: Readonly<
  Record<Criterion, (candidate: CandidateFeatures, offer: OfferFeatures) => Part>
> = {
  skills: skillsComponent,
  occupation: occupationSectorComponent,
  location: locationComponent,
  experience: experienceComponent,
  availability: availabilityComponent,
  languagesEducation: languagesEducationComponent,
};

/** Same aggregation as languages/education: mean of the specified professional dimensions, within 20 points. */
export function occupationSectorComponent(
  candidate: CandidateFeatures,
  offer: OfferFeatures,
): Part {
  if (offer.sectorId == null) return occupationComponent(candidate, offer);
  const sectorRatio = candidate.sectorId === offer.sectorId ? 1 : 0;
  const occupation = occupationComponent(candidate, offer);
  const ratio = offer.occupation === null ? sectorRatio : (sectorRatio + occupation.ratio) / 2;
  return {
    ratio,
    status: graded(ratio),
    code: "OCCUPATION_SECTOR",
    details: {
      sector: {
        requiredId: offer.sectorId,
        declaredId: candidate.sectorId ?? null,
        ratio: sectorRatio,
      },
      occupation:
        offer.occupation === null ? null : { code: occupation.code, ratio: occupation.ratio },
    },
  };
}

/** Pondérations valides : 6 entiers entre 0 et 100, de somme 100. */
export function validWeights(weights: MatchingWeights): boolean {
  const values = CRITERIA.map((criterion) => weights[criterion]);
  return (
    values.every((value) => Number.isInteger(value) && value >= 0 && value <= 100) &&
    values.reduce((sum, value) => sum + value, 0) === 100
  );
}

/** Score d'un candidat pour une offre, avec ses composantes et ses raisons principales. */
export function computeMatch(
  candidate: CandidateFeatures,
  offer: OfferFeatures,
  weights: MatchingWeights,
): MatchResult {
  if (!validWeights(weights)) throw new Error("Pondérations invalides (6 entiers, somme 100)");
  const components = CRITERIA.map((criterion): MatchComponent => {
    const part = RULES[criterion](candidate, offer);
    const ratio = Math.min(1, Math.max(0, part.ratio));
    const weight = weights[criterion];
    return {
      criterion,
      weight,
      ratio: Math.round(ratio * 10_000) / 10_000,
      // Centièmes de point calculés sur la part exacte : somme sans dérive des nombres flottants.
      points: Math.round(weight * ratio * 100) / 100,
      status: part.status,
      code: part.code,
      details: part.details ?? {},
    };
  });
  const cents = components.reduce((sum, item) => sum + Math.round(item.points * 100), 0);
  return { score: Math.round(cents / 100), components, reasons: reasonsOf(components) };
}

/**
 * Raisons principales : points forts (critère précisé, au moins la moitié des points, du plus grand apport au plus
 * petit) puis écarts (points perdus, du plus grand au plus petit). Égalité : ordre des critères du CDC.
 */
export function reasonsOf(components: readonly MatchComponent[]): MatchReason[] {
  const order = (item: MatchComponent) => CRITERIA.indexOf(item.criterion);
  const reason = (kind: MatchReason["kind"], item: MatchComponent): MatchReason => ({
    kind,
    criterion: item.criterion,
    code: item.code,
    points: item.points,
    lost: Math.round((item.weight - item.points) * 100) / 100,
  });
  const strengths = components
    .filter((item) => item.status !== "NOT_SPECIFIED" && item.weight > 0 && item.ratio >= 0.5)
    .sort((a, b) => b.points - a.points || order(a) - order(b))
    .slice(0, 3)
    .map((item) => reason("STRENGTH", item));
  const gaps = components
    .filter((item) => item.status !== "NOT_SPECIFIED" && item.status !== "MATCH")
    .filter((item) => item.weight - item.points > 0)
    .sort((a, b) => b.weight - b.points - (a.weight - a.points) || order(a) - order(b))
    .slice(0, 2)
    .map((item) => reason("GAP", item));
  return [...strengths, ...gaps];
}
