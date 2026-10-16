import { z } from "zod";

export const VISIBILITIES = ["VISIBLE", "HIDDEN", "ON_APPLICATION_ONLY"] as const;
export const AVAILABILITIES = ["IMMEDIATE", "FROM_DATE"] as const;
export const WORK_TYPES = ["FULL_TIME", "PART_TIME", "INTERNSHIP", "MISSION"] as const;

/** Texte sur une ligne : espaces de bord retirés, non vide, sans caractère de contrôle, borné. */
export const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value), { message: "control_characters" });

/** Date calendaire `AAAA-MM-JJ` réelle (le 2026-02-30 est refusé). */
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) => {
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    },
    { message: "invalid_date" },
  );

/**
 * Profil de base (PUT : remplacement complet). Objet strict : tout champ inconnu — notamment un
 * `candidateId`, `userId`, `ownerId` ou `profileOwnerId` — est refusé (400), jamais interprété.
 */
export const profileInputSchema = z
  .strictObject({
    firstName: line(100),
    lastName: line(100),
    headline: line(120).nullable().default(null),
    cityId: z.uuid().nullable().default(null),
    mobilityRegionIds: z
      .array(z.uuid())
      .max(12)
      .default([])
      .refine((ids) => new Set(ids).size === ids.length, { message: "duplicates" }),
    availability: z.enum(AVAILABILITIES).nullable().default(null),
    availableFrom: calendarDate.nullable().default(null),
    workTypes: z
      .array(z.enum(WORK_TYPES))
      .max(WORK_TYPES.length)
      .default([])
      .refine((types) => new Set(types).size === types.length, { message: "duplicates" }),
    visibility: z.enum(VISIBILITIES),
  })
  .superRefine((profile, context) => {
    // Cohérence de la disponibilité : une date n'a de sens (et n'est exigée) que pour « à partir de ».
    if (profile.availability === "FROM_DATE" && profile.availableFrom === null) {
      context.addIssue({ code: "custom", path: ["availableFrom"], message: "required" });
    }
    if (profile.availability !== "FROM_DATE" && profile.availableFrom !== null) {
      context.addIssue({ code: "custom", path: ["availableFrom"], message: "not_allowed" });
    }
  });

export type ProfileInput = z.output<typeof profileInputSchema>;

// Réponse (documentation OpenAPI).
export const labelled = {
  id: z.uuid(),
  code: z.string(),
  labelFr: z.string(),
  labelAr: z.string(),
};
export const profileSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  headline: z.string().nullable(),
  city: z.object({ ...labelled, regionId: z.uuid() }).nullable(),
  mobilityRegions: z.array(z.object(labelled)),
  availability: z.enum(AVAILABILITIES).nullable(),
  availableFrom: z.string().nullable(),
  workTypes: z.array(z.enum(WORK_TYPES)),
  visibility: z.enum(VISIBILITIES),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const profileResponseSchema = z.object({ profile: profileSchema.nullable() });

export type ProfileView = z.infer<typeof profileSchema>;
