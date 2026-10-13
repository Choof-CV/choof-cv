import { z } from "zod";
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
} from "../candidate-jobs/candidate-jobs.schemas.js";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { labelled, profileSchema } from "../candidate-profile/candidate-profile.schemas.js";
import { subtitlesViewSchema } from "../candidate-profile/candidate-video.schemas.js";
import {
  educationSchema,
  experienceSchema,
  languageSchema,
  skillSchema,
} from "../candidate-profile/candidate-sections.schemas.js";
import { paragraph } from "./company.schemas.js";

/**
 * Statuts que l'entreprise peut donner à une candidature (§7.4 « faire évoluer leur statut ») : jamais « envoyée »
 * (création par le candidat) ni « retirée » (réservée au candidat, §6.4).
 */
export const RECRUITER_STATUSES = [
  "VIEWED",
  "SHORTLISTED",
  "INTERVIEW",
  "HIRED",
  "REJECTED",
] as const;
export type RecruiterStatus = (typeof RECRUITER_STATUSES)[number];

/**
 * Transitions permises à l'entreprise (règle conservatrice, décision ouverte O-039) : uniquement vers l'avant ;
 * « retenue », « refusée » et « retirée » sont définitives. « Consultée » est donnée automatiquement à la première
 * ouverture de la candidature par l'entreprise.
 */
export const RECRUITER_TRANSITIONS: Readonly<
  Record<ApplicationStatus, readonly RecruiterStatus[]>
> = {
  SENT: ["VIEWED", "SHORTLISTED", "INTERVIEW", "HIRED", "REJECTED"],
  VIEWED: ["SHORTLISTED", "INTERVIEW", "HIRED", "REJECTED"],
  SHORTLISTED: ["INTERVIEW", "HIRED", "REJECTED"],
  INTERVIEW: ["HIRED", "REJECTED"],
  HIRED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

export function allowedRecruiterStatuses(status: ApplicationStatus): readonly RecruiterStatus[] {
  return RECRUITER_TRANSITIONS[status];
}

export const statusInputSchema = z.strictObject({ status: z.enum(RECRUITER_STATUSES) });
export const noteInputSchema = z.strictObject({ body: paragraph(2000) });
export const receivedApplicationsQuerySchema = z.strictObject({
  status: z.enum(APPLICATION_STATUSES).optional(),
  ...pageQuery,
});
export type ReceivedApplicationsQuery = z.output<typeof receivedApplicationsQuerySchema>;

// Réponses (documentation OpenAPI). Jamais de coordonnées du candidat (A12, §7.1) ni d'identifiant de compte.
const candidateSummary = z.object({
  firstName: z.string(),
  lastName: z.string(),
  headline: z.string().nullable(),
  city: z.object({ ...labelled, regionId: z.uuid() }).nullable(),
});

export const receivedApplicationSchema = z.object({
  id: z.uuid(),
  status: z.enum(APPLICATION_STATUSES),
  job: z.object({ id: z.uuid(), title: z.string() }),
  /** `null` pour une candidature retirée : le profil n'est plus communiqué. */
  candidate: candidateSummary.nullable(),
  videoCv: z.object({ title: z.string(), durationMs: z.int() }),
  hasCv: z.boolean(),
  allowedStatuses: z.array(z.enum(RECRUITER_STATUSES)),
  statusChangedAt: z.string(),
  createdAt: z.string(),
});
export type ReceivedApplicationView = z.infer<typeof receivedApplicationSchema>;

export const noteSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  author: z
    .object({ firstName: z.string().nullable(), lastName: z.string().nullable() })
    .nullable(),
  mine: z.boolean(),
  createdAt: z.string(),
});
export type NoteView = z.infer<typeof noteSchema>;

export const receivedApplicationDetailSchema = receivedApplicationSchema.extend({
  /** Profil Choof CV du candidat (§6.4) ; `null` si la candidature est retirée. */
  profile: z
    .object({
      profile: profileSchema.omit({ visibility: true, createdAt: true, updatedAt: true }),
      hasPhoto: z.boolean(),
      experiences: z.array(experienceSchema.omit({ id: true, createdAt: true, updatedAt: true })),
      educations: z.array(educationSchema.omit({ id: true, createdAt: true, updatedAt: true })),
      skills: z.array(skillSchema),
      languages: z.array(languageSchema.omit({ createdAt: true, updatedAt: true })),
    })
    .nullable(),
  video: z.object({
    title: z.string(),
    durationMs: z.int(),
    width: z.int(),
    height: z.int(),
    mimeType: z.string(),
    /** Streaming adaptatif disponible (`…/video/stream.m3u8`) ; sinon lecture progressive (`…/video`). */
    hasStream: z.boolean(),
    /** Sous-titres figés avec la vidéo ; `null` sans sous-titres. */
    subtitles: subtitlesViewSchema,
  }),
  cv: z.object({ filename: z.string(), sizeBytes: z.int() }).nullable(),
  history: z.array(
    z.object({
      from: z.enum(APPLICATION_STATUSES).nullable(),
      to: z.enum(APPLICATION_STATUSES),
      at: z.string(),
      by: z.enum(["CANDIDATE", "COMPANY"]).nullable(),
    }),
  ),
  notes: z.array(noteSchema),
});
export type ReceivedApplicationDetailView = z.infer<typeof receivedApplicationDetailSchema>;
