import { z } from "zod";

// Paramètres de requête (chaînes de l'URL) : toute valeur invalide → 400 VALIDATION_FAILED.
const q = z.string().trim().min(2).max(64).optional();
const limit = z.coerce.number().int().min(1).max(100).default(50);

export const citiesQuerySchema = z.object({ regionId: z.uuid().optional(), q, limit });
export const occupationsQuerySchema = z.object({
  q,
  kind: z.enum(["FAMILY", "OCCUPATION"]).optional(),
  parentId: z.uuid().optional(),
  limit,
});
export const skillsQuerySchema = z.object({ q, limit });

// Réponses : champs strictement nécessaires au mobile (jamais de coordonnées GPS ni de données internes).
const item = {
  id: z.uuid(),
  code: z.string(),
  labelFr: z.string(),
  labelAr: z.string(),
  sortOrder: z.number().int(),
};
export const referentialItemSchema = z.object(item);
export const cityItemSchema = z.object({ ...item, regionId: z.uuid() });
export const occupationItemSchema = z.object({
  ...item,
  kind: z.enum(["FAMILY", "OCCUPATION"]),
  parentId: z.uuid().nullable(),
});

export const listOf = (schema: z.ZodType) => z.object({ items: z.array(schema) });

export type ReferentialItem = z.infer<typeof referentialItemSchema>;
export type CityItem = z.infer<typeof cityItemSchema>;
export type OccupationItem = z.infer<typeof occupationItemSchema>;
