// Contrat de `/v1/candidate/video-cvs` et `/v1/candidate/video-cv-settings`
// (apps/api/src/candidate-profile/candidate-video.*).
import type { LabelledRef } from "../candidateProfile/types.ts";
import type { Subtitles } from "./subtitles.ts";

/** Statuts du CDC §6.3 : brouillon, en cours de traitement, publié, refusé, archivé. */
export const VIDEO_CV_STATUSES = [
  "DRAFT",
  "PROCESSING",
  "PUBLISHED",
  "REFUSED",
  "ARCHIVED",
] as const;
export type VideoCvStatus = (typeof VIDEO_CV_STATUSES)[number];

/** Guide à l'écran (§6.3) : présentation, expérience, compétences, disponibilité, motivation. */
export const VIDEO_GUIDE_STEPS = [
  "introduction",
  "experience",
  "skills",
  "availability",
  "motivation",
] as const;

export interface VideoCv {
  id: string;
  status: VideoCvStatus;
  title: string | null;
  occupation: LabelledRef | null;
  skills: LabelledRef[];
  durationMs: number;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: string;
  /** Streaming adaptatif (HLS) disponible ; absent ou faux : lecture progressive. */
  hasStream?: boolean;
  /** Sous-titres saisis (§6.3) ; `null` ou absent : aucun. */
  subtitles?: Subtitles | null;
  thumbnail: { mimeType: string; width: number; height: number };
  /** Échec du traitement, ou refus par la modération après publication (Lot 3.K, A7). */
  refusalReason: "PROCESSING_FAILED" | "MODERATION" | null;
  /** Motif écrit par la modération (refus MODERATION). */
  moderationReason: string | null;
  /**
   * Partage dans le fil public visible sans compte (opt-in, révocable) ; `blockedReason` : retrait par la
   * modération. Absent : API antérieure (pas de fil public).
   */
  publicListing?: PublicListing;
  missingForPublication: ("title" | "occupation" | "skills")[];
  processedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicListing {
  enabled: boolean;
  consentedAt: string | null;
  textVersion: string | null;
  blockedReason: string | null;
}

/**
 * Version du texte d'explication du fil public affiché avant l'accord du candidat (`videoCv.publicListing.explanation`).
 * Identique à l'API (PUBLIC_LISTING_TEXT_VERSION) ; à changer avec le texte.
 */
export const PUBLIC_LISTING_TEXT_VERSION = "2026-10-15";

/** Paramètres réglables par l'administration (durées) et limite de taille. */
export interface VideoCvSettings {
  minDurationSeconds: number;
  maxDurationSeconds: number;
  maxSizeBytes: number;
}

/** Métadonnées envoyées (PUT) : aucun identifiant de propriétaire. */
export interface VideoCvMetadataInput {
  title: string | null;
  occupationId: string | null;
  skillIds: string[];
}

/** Vidéo choisie sur l'appareil (enregistrée ou importée), avec ce qu'en dit le sélecteur. */
export interface PickedVideo {
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
}
