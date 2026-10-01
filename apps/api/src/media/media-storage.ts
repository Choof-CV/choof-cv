/**
 * Stockage des fichiers privés (Lot 3.D : photo de profil, CV PDF). Les octets ne sont jamais stockés dans
 * PostgreSQL : la base ne garde que la clé et les métadonnées. Aucun accès public : les fichiers ne sont
 * servis que par l'API, au propriétaire authentifié.
 *
 * Implémentation fournie : S3 (`S3MediaStorage`), compatible avec le stockage local de développement
 * (SeaweedFS, D-041). Stockage de production : D-009, à valider.
 */
export interface MediaStorage {
  /** Écrit (ou remplace) un objet. */
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Contenu d'un objet, ou `null` s'il n'existe pas. */
  get(key: string): Promise<Buffer | null>;
  /**
   * Octets [start, end] (bornes incluses) d'un objet, ou `null` s'il n'existe pas : lecture progressive
   * d'une vidéo (requêtes HTTP `Range` des lecteurs) sans charger l'objet entier.
   */
  getRange(key: string, start: number, end: number): Promise<Buffer | null>;
  /** Supprime un objet ; sans erreur s'il n'existe pas. */
  delete(key: string): Promise<void>;
}

/** Jeton d'injection ; vaut `null` quand aucun stockage n'est configuré (routes média : 503). */
export const MEDIA_STORAGE = Symbol("MEDIA_STORAGE");

/** Échec du stockage (indisponible, refus, réponse inattendue) : jamais le contenu ni les clés d'accès. */
export class MediaStorageError extends Error {
  override readonly name = "MediaStorageError";
}

/** Clés générées par le serveur uniquement (jamais un nom de fichier du client) : `candidate-media/<uuid>`. */
export const STORAGE_KEY_PATTERN =
  /^candidate-media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
