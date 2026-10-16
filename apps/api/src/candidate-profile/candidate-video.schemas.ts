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

/** Sous-titres (§6.3) : limites de saisie. */
export const SUBTITLE_LANGUAGES = ["fr", "ar"] as const;
export const SUBTITLES_MAX_CUES = 200;
export const SUBTITLE_TEXT_MAX_LENGTH = 120;
export const SUBTITLE_CUE_MIN_MS = 300;
export const SUBTITLE_CUE_MAX_MS = 10_000;

/** Caractère de contrôle (le retour à la ligne est permis). */
const isControl = (char: string) => {
  const code = char.charCodeAt(0);
  return (code < 0x20 && code !== 0x0a) || code === 0x7f;
};

const cueSchema = z.strictObject({
  startMs: z.int().min(0),
  endMs: z.int().min(1),
  // Deux lignes au plus ; aucun caractère de contrôle.
  text: z
    .string()
    .trim()
    .min(1)
    .max(SUBTITLE_TEXT_MAX_LENGTH)
    .refine((text) => ![...text].some(isControl), { message: "control" })
    .refine((text) => text.split("\n").length <= 2, { message: "too_many_lines" }),
});

/**
 * Sous-titres d'un CV vidéo (PUT : remplacement complet) : une langue, phrases dans l'ordre, sans
 * chevauchement, chacune entre 0,3 et 10 s. Liste vide : sous-titres supprimés. La fin de la dernière phrase est
 * contrôlée par le service (durée de la vidéo).
 */
export const videoCvSubtitlesSchema = z
  .strictObject({
    language: z.enum(SUBTITLE_LANGUAGES),
    cues: z.array(cueSchema).max(SUBTITLES_MAX_CUES),
  })
  .superRefine((value, context) => {
    value.cues.forEach((cue, index) => {
      const length = cue.endMs - cue.startMs;
      if (length < SUBTITLE_CUE_MIN_MS || length > SUBTITLE_CUE_MAX_MS) {
        context.addIssue({ code: "custom", path: ["cues", index, "endMs"], message: "duration" });
      }
      const previous = value.cues[index - 1];
      if (previous !== undefined && cue.startMs < previous.endMs) {
        context.addIssue({ code: "custom", path: ["cues", index, "startMs"], message: "overlap" });
      }
    });
  });
export type VideoCvSubtitles = z.output<typeof videoCvSubtitlesSchema>;
export const subtitlesViewSchema = z
  .object({
    language: z.enum(SUBTITLE_LANGUAGES),
    cues: z.array(z.object({ startMs: z.int(), endMs: z.int(), text: z.string() })),
  })
  .nullable();

/**
 * Version du texte d'explication du fil public affiché au candidat avant son accord (consentement traçable). À
 * changer avec le texte : un accord donné sur une ancienne version est refusé (409 `text_version_outdated`).
 */
export const PUBLIC_LISTING_TEXT_VERSION = "2026-10-15";

/** Partage d'un CV vidéo dans le fil public visible sans compte (opt-in, révocable). */
export const publicListingInputSchema = z.strictObject({
  enabled: z.boolean(),
  /** Version du texte d'explication affiché ; exigée pour activer. */
  textVersion: z.string().trim().min(1).max(32).optional(),
});
export type PublicListingInput = z.output<typeof publicListingInputSchema>;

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
  /** Sous-titres saisis par le candidat (§6.3) ; `null` sans sous-titres. */
  subtitles: subtitlesViewSchema,
  /** Streaming adaptatif disponible (`…/video/stream.m3u8`) ; sinon lecture progressive (`…/video`). */
  hasStream: z.boolean(),
  thumbnail: z.object({ mimeType: z.string(), width: z.int(), height: z.int() }),
  refusalReason: z.enum(VIDEO_CV_REFUSAL_REASONS).nullable(),
  /** Motif écrit par la modération (refus MODERATION) ; `null` sinon. */
  moderationReason: z.string().nullable(),
  /** Partage dans le fil public (opt-in) ; `blockedReason` : retrait par la modération, qui empêche de le réactiver. */
  publicListing: z.object({
    enabled: z.boolean(),
    consentedAt: z.string().nullable(),
    textVersion: z.string().nullable(),
    blockedReason: z.string().nullable(),
  }),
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
