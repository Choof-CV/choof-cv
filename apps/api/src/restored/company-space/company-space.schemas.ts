import { z } from "zod";
import { jobSummarySchema } from "../candidate-jobs/candidate-jobs.schemas.js";
import { labelled } from "../candidate-profile/candidate-profile.schemas.js";
import { COMPANY_SIZES } from "../recruiter/company.schemas.js";
import {
  SPEED_MEETING_ACCESS,
  SPEED_MEETING_MODES,
  SPEED_MEETING_STATUSES,
} from "../speed-meetings/speed-meetings.schemas.js";

// Espace de l'entreprise vu par le candidat (CDC §7.1 « espace identifiable avec logo, présentation, secteur,
// localisation, offres actives, annonces et événements » ; §9.4 « Diffusion … dans l'espace de l'entreprise »).

/** Nombre d'offres et d'événements listés dans l'espace (le total est toujours renvoyé). */
export const COMPANY_SPACE_ITEMS = 20;

const reference = z.object(labelled);

export const companySpaceEventSchema = z.object({
  id: z.uuid(),
  status: z.enum(SPEED_MEETING_STATUSES),
  title: z.string(),
  urgent: z.boolean(),
  mode: z.enum(SPEED_MEETING_MODES),
  access: z.enum(SPEED_MEETING_ACCESS),
  city: z.object({ ...labelled, regionId: z.uuid() }),
  date: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  startsAt: z.string(),
  places: z.int(),
  placesLeft: z.int(),
});
export type CompanySpaceEvent = z.infer<typeof companySpaceEventSchema>;

/** Fiche publique : jamais le représentant ni ses coordonnées (A12), jamais le statut interne de modération. */
export const companySpaceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  sector: reference.nullable(),
  city: z.object({ ...labelled, regionId: z.uuid() }).nullable(),
  sizeRange: z.enum(COMPANY_SIZES).nullable(),
  description: z.string().nullable(),
  websiteUrl: z.string().nullable(),
  socialUrls: z.array(z.string()),
  /** Entreprise vérifiée par l'administration (§7.1). */
  verified: z.boolean(),
  logo: z
    .object({ mimeType: z.string(), width: z.int(), height: z.int(), updatedAt: z.string() })
    .nullable(),
  jobs: z.object({ total: z.int(), items: z.array(jobSummarySchema) }),
  speedMeetings: z.object({ total: z.int(), items: z.array(companySpaceEventSchema) }),
});
export type CompanySpaceView = z.infer<typeof companySpaceSchema>;
