// Contrat de `/v1/candidate/profile/{photo,cv}` (apps/api/src/candidate-profile/candidate-media.*).

export interface ProfilePhoto {
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateCv {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

/** Fichier choisi sur l'appareil (galerie, appareil photo, documents). */
export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
  /** Taille connue du sélecteur, sinon `null` (l'API contrôle toujours). */
  size: number | null;
}

/** Résultat d'une sélection : fichier, annulation, ou autorisation refusée (appareil photo). */
export type PickOutcome =
  { status: "picked"; file: PickedFile } | { status: "canceled" } | { status: "denied" };

/** Limites affichées et contrôlées avant envoi (mêmes valeurs que l'API). */
export const MEDIA_LIMITS = {
  photoMaxBytes: 5 * 1024 * 1024,
  cvMaxBytes: 10 * 1024 * 1024,
} as const;

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
