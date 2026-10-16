import { z } from "zod";
import { pageQuery } from "../candidate-jobs/pagination.js";

/** Taille de page du fil public : courte (une vidéo par écran), bornée contre l'aspiration des profils. */
export const TALENTS_PAGE_DEFAULT = 5;
export const TALENTS_PAGE_MAX = 10;

export const talentsQuerySchema = z.strictObject({
  cursor: pageQuery.cursor,
  limit: z.coerce.number().int().min(1).max(TALENTS_PAGE_MAX).default(TALENTS_PAGE_DEFAULT),
});
export type TalentsQuery = z.output<typeof talentsQuerySchema>;

const reference = z.object({
  id: z.uuid(),
  code: z.string(),
  labelFr: z.string(),
  labelAr: z.string(),
});

/**
 * Talent du fil public (visible sans compte) : présentation professionnelle seulement. JAMAIS de nom de famille,
 * de photo de profil, de coordonnées, de CV PDF, d'expériences détaillées ni d'identifiant de compte.
 */
export const publicTalentSchema = z.object({
  /** Identifiant du CV vidéo publié (désigne le talent dans les routes publiques). */
  id: z.uuid(),
  video: z.object({
    title: z.string(),
    durationMs: z.int(),
    width: z.int(),
    height: z.int(),
    hasStream: z.boolean(),
    hasSubtitles: z.boolean(),
    occupation: reference.nullable(),
    skills: z.array(reference),
    publishedAt: z.string(),
  }),
  candidate: z.object({
    firstName: z.string(),
    headline: z.string().nullable(),
    city: reference.nullable(),
    availability: z.enum(["IMMEDIATE", "FROM_DATE"]).nullable(),
    availableFrom: z.string().nullable(),
    workTypes: z.array(z.enum(["FULL_TIME", "PART_TIME", "INTERNSHIP", "MISSION"])),
  }),
});
export type PublicTalentView = z.infer<typeof publicTalentSchema>;
