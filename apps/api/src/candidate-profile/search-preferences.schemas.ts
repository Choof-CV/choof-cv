import { z } from "zod";
export const searchPreferencesSchema = z.strictObject({
  sectorId: z.uuid().nullable(),
  remoteWork: z.boolean().nullable(),
  responsibilityLevelId: z.uuid().nullable().default(null),
  educationDomainId: z.uuid().nullable().default(null),
  contractTypeIds: z
    .array(z.uuid())
    .refine((ids) => new Set(ids).size === ids.length, { message: "duplicates" }),
});
export type SearchPreferences = z.infer<typeof searchPreferencesSchema>;
export const searchPreferencesResponseSchema = z.object({ preferences: searchPreferencesSchema });
