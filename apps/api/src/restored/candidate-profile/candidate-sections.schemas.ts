import { z } from "zod";
import { labelled, line } from "./candidate-profile.schemas.js";

/** Nombre maximal d'éléments par candidat (listes lisibles, requêtes bornées). */
export const SECTION_LIMITS = {
  experiences: 50,
  educations: 50,
  skills: 50,
  languages: 20,
  skillProposals: 20,
} as const;

export const EDUCATION_KINDS = ["DEGREE", "CERTIFICATION"] as const;
/**
 * Niveau déclaré d'une langue (§6.2 « langue et niveau déclaré »).
 *
 * DÉCISION PROVISOIRE DE REPRÉSENTATION, non imposée par le CDC (qui ne fixe aucune échelle) : quatre niveaux
 * ordonnés, du plus faible au plus élevé. Source unique côté API ; même liste dans la contrainte
 * `candidate_languages_level_check` et dans l'application mobile (`LANGUAGE_LEVELS`). Changement d'échelle
 * (ex. CECR A1–C2) : voir docs/database/candidate-profile.md (migration de correspondance dédiée).
 */
export const LANGUAGE_LEVELS = ["BASIC", "INTERMEDIATE", "FLUENT", "NATIVE"] as const;

export const SKILL_PROPOSAL_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

/** Texte sur plusieurs lignes : sauts de ligne permis, aucun autre caractère de contrôle. */
const paragraph = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/(?!\n)\p{Cc}/u.test(value), { message: "control_characters" });

/** Mois `AAAA-MM` (1900-01 à 2100-12). */
const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .refine(
    (value) => Number(value.slice(0, 4)) >= MIN_YEAR && Number(value.slice(0, 4)) <= MAX_YEAR,
    {
      message: "out_of_range",
    },
  );

const year = z.int().min(MIN_YEAR).max(MAX_YEAR);

/**
 * Expérience professionnelle (création et PUT : remplacement complet). Objet strict : aucun identifiant de
 * propriétaire n'est accepté. Expérience actuelle ⇔ pas de date de fin ; la fin n'est pas antérieure au début.
 */
export const experienceInputSchema = z
  .strictObject({
    jobTitle: line(120),
    companyName: line(120).nullable().default(null),
    startMonth: month,
    endMonth: month.nullable().default(null),
    isCurrent: z.boolean().default(false),
    description: paragraph(2000).nullable().default(null),
  })
  .superRefine((experience, context) => {
    if (experience.isCurrent && experience.endMonth !== null) {
      context.addIssue({ code: "custom", path: ["endMonth"], message: "not_allowed" });
    }
    if (!experience.isCurrent && experience.endMonth === null) {
      context.addIssue({ code: "custom", path: ["endMonth"], message: "required" });
    }
    if (experience.endMonth !== null && experience.endMonth < experience.startMonth) {
      context.addIssue({ code: "custom", path: ["endMonth"], message: "before_start" });
    }
  });
export type ExperienceInput = z.output<typeof experienceInputSchema>;

/**
 * Formation : diplôme ou certification (§6.2). Niveau d'études (référentiel) facultatif et réservé aux
 * diplômes ; années facultatives, la fin n'étant pas antérieure au début.
 */
export const educationInputSchema = z
  .strictObject({
    kind: z.enum(EDUCATION_KINDS),
    title: line(150),
    institution: line(150).nullable().default(null),
    educationLevelId: z.uuid().nullable().default(null),
    startYear: year.nullable().default(null),
    endYear: year.nullable().default(null),
  })
  .superRefine((education, context) => {
    if (education.kind !== "DEGREE" && education.educationLevelId !== null) {
      context.addIssue({ code: "custom", path: ["educationLevelId"], message: "not_allowed" });
    }
    if (
      education.startYear !== null &&
      education.endYear !== null &&
      education.endYear < education.startYear
    ) {
      context.addIssue({ code: "custom", path: ["endYear"], message: "before_start" });
    }
  });
export type EducationInput = z.output<typeof educationInputSchema>;

/** Ajout d'une compétence du référentiel (APPROVED et active, vérifié par le service). */
export const skillInputSchema = z.strictObject({ skillId: z.uuid() });

/**
 * Proposition manuelle de compétence (§6.2 « ajout manuel contrôlé ») : texte libre d'une ligne, 2 à 80
 * caractères, avec au moins une lettre ou un chiffre (hors tatweel arabe, retiré par la normalisation).
 * Les espaces internes sont réduits par le service. Ce n'est PAS une compétence du catalogue.
 */
export const skillProposalInputSchema = z.strictObject({
  label: line(80)
    .refine((value) => value.length >= 2, { message: "too_short" })
    .refine((value) => /[\p{L}\p{N}]/u.test(value.replaceAll("\u0640", "")), {
      message: "no_letter",
    }),
});

/** Ajout d'une langue du référentiel (active) avec son niveau déclaré. */
export const languageInputSchema = z.strictObject({
  languageId: z.uuid(),
  level: z.enum(LANGUAGE_LEVELS),
});
/** Modification du niveau d'une langue déjà déclarée. */
export const languageLevelSchema = z.strictObject({ level: z.enum(LANGUAGE_LEVELS) });

// Réponses (documentation OpenAPI).
const reference = z.object(labelled);
export const experienceSchema = z.object({
  id: z.uuid(),
  jobTitle: z.string(),
  companyName: z.string().nullable(),
  startMonth: z.string(),
  endMonth: z.string().nullable(),
  isCurrent: z.boolean(),
  description: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const educationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(EDUCATION_KINDS),
  title: z.string(),
  institution: z.string().nullable(),
  educationLevel: reference.nullable(),
  startYear: z.int().nullable(),
  endYear: z.int().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const skillSchema = reference;
export const languageSchema = z.object({
  language: reference,
  level: z.enum(LANGUAGE_LEVELS),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const skillProposalSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  status: z.enum(SKILL_PROPOSAL_STATUSES),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ExperienceView = z.infer<typeof experienceSchema>;
export type SkillProposalView = z.infer<typeof skillProposalSchema>;
export type EducationView = z.infer<typeof educationSchema>;
export type SkillView = z.infer<typeof skillSchema>;
export type LanguageView = z.infer<typeof languageSchema>;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];
