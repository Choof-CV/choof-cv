import { z } from "zod";
import { labelled, line } from "./candidate-profile.schemas.js";

/** Statuts du CDC §6.3 : brouillon, en cours de traitement, publié, refusé, archivé. */
export const VIDEO_CV_STATUSES = [
  "DRAFT",
  "PROCESSING",
  "PUBLISHED",
  "REFUSED",
  "ARCHIVED",
] as const;
export type VideoCvStatus = (typeof VIDEO_CV_STATUSES)[number];

/** Motifs codés d'un refus : échec du traitement, ou modération après publication (Lot 3.K, A7). */
export const VIDEO_CV_REFUSAL_REASONS = ["PROCESSING_FAILED", "MODERATION"] as const;

/** Compétences mises en avant par vidéo (liste lisible, référentiel `skills`). */
export const VIDEO_CV_MAX_SKILLS = 10;

/**
 * Métadonnées d'un CV vidéo (PUT : remplacement complet) : titre, catégorie métier (référentiel
 * `occupations`), compétences (référentiel `skills`). Obligatoires pour publier, facultatives avant.
 */
export const videoCvMetadataSchema = z.strictObject({
  title: line(80).nullable().default(null),
  occupationId: z.uuid().nullable().default(null),
  skillIds: z
    .array(z.uuid())
    .max(VIDEO_CV_MAX_SKILLS)
    .default([])
    .refine((ids) => new Set(ids).size === ids.length, { message: "duplicates" }),
});
export type VideoCvMetadata = z.output<typeof videoCvMetadataSchema>;

// Réponses (documentation OpenAPI).
const reference = z.object(labelled);
export const videoCvSchema = z.object({
  id: z.uuid(),
  status: z.enum(VIDEO_CV_STATUSES),
  title: z.string().nullable(),
  occupation: reference.nullable(),
  skills: z.array(reference),
  durationMs: z.int(),
  width: z.int(),
  height: z.int(),
  sizeBytes: z.int(),
  mimeType: z.string(),
  /** Streaming adaptatif disponible (`…/video/stream.m3u8`) ; sinon lecture progressive (`…/video`). */
  hasStream: z.boolean(),
  thumbnail: z.object({ mimeType: z.string(), width: z.int(), height: z.int() }),
  refusalReason: z.enum(VIDEO_CV_REFUSAL_REASONS).nullable(),
  /** Motif écrit par la modération (refus MODERATION) ; `null` sinon. */
  moderationReason: z.string().nullable(),
  /** Conditions de publication encore manquantes (vide : publiable si le statut le permet). */
  missingForPublication: z.array(z.enum(["title", "occupation", "skills"])),
  processedAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VideoCvView = z.infer<typeof videoCvSchema>;

export const videoCvSettingsSchema = z.object({
  minDurationSeconds: z.int(),
  maxDurationSeconds: z.int(),
  maxSizeBytes: z.int(),
});
export type VideoCvSettings = z.infer<typeof videoCvSettingsSchema>;
