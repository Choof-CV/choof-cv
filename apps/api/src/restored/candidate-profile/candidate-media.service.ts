import { redactText } from "../common/errors/redaction.js";
import { createHash, randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { type CandidateIdentity, ownedByCandidate } from "../auth/candidate-ownership.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import {
  type InspectionFailure,
  inspectPdf,
  inspectPhoto,
  MEDIA_LIMITS,
  sanitizePdfFilename,
  stripJpegMetadata,
} from "../media/file-inspection.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { CandidateProfileRepository } from "./candidate-profile.repository.js";
import {
  CandidateMediaRepository,
  type MediaMetadata,
  type MediaPurpose,
  type MediaRow,
} from "./candidate-media.repository.js";
import { CandidateSectionsRepository } from "./candidate-sections.repository.js";

/** Fichier reçu (multipart) : nom et type sont déclarés par le client, donc non fiables. */
export interface UploadedMedia {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface PhotoView {
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
}

export interface CvView {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface MediaContent {
  bytes: Buffer;
  mimeType: string;
  filename: string | null;
}

const ownerOf = (row: { user_id: string }) => row.user_id;

function photoView(row: MediaRow): PhotoView {
  return {
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    width: row.width ?? 0,
    height: row.height ?? 0,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function cvView(row: MediaRow): CvView {
  return {
    filename: row.original_filename ?? "cv.pdf",
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** Nombre de clés libérées traitées après chaque modification (purge progressive de la file). */
const PURGE_BATCH = 10;

/**
 * Photo de profil et CV PDF du candidat connecté (CDC §6.2, facultatifs). Propriétaire : TOUJOURS
 * `candidate.userId` (session). Contenu vérifié par le serveur (signatures), jamais sur la foi du client.
 *
 * Cohérence base / stockage (aucun objet orphelin, aucune référence vers un objet absent) :
 * 1. le fichier est entièrement validé ;
 * 2. sa nouvelle clé (générée ici) est inscrite « en attente » dans `media_storage_deletions` ;
 * 3. l'objet est écrit dans le stockage (échec : objet et clé retirés, l'ancien fichier reste actif) ;
 * 4. une transaction remplace la référence et confirme l'envoi ; l'ancienne clé est mise en file par un
 *    déclencheur (échec : le nouvel objet est supprimé, l'ancien fichier reste actif) ;
 * 5. seulement ensuite, l'ancien objet est supprimé du stockage (échec : la clé reste en file, supprimée
 *    lors d'une purge ultérieure).
 */
@Injectable()
export class CandidateMediaService {
  private readonly logger = new Logger(CandidateMediaService.name);

  constructor(
    @Inject(CandidateProfileRepository) private readonly profiles: CandidateProfileRepository,
    @Inject(CandidateSectionsRepository) private readonly sections: CandidateSectionsRepository,
    @Inject(CandidateMediaRepository) private readonly media: CandidateMediaRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
  ) {}

  // Lecture.

  async getPhoto(candidate: CandidateIdentity): Promise<PhotoView | null> {
    const row = await this.media.find(candidate.userId, "PROFILE_PHOTO");
    return row === undefined ? null : photoView(ownedByCandidate(row, candidate, ownerOf));
  }

  async getCv(candidate: CandidateIdentity): Promise<CvView | null> {
    const row = await this.media.find(candidate.userId, "CV_PDF");
    return row === undefined ? null : cvView(ownedByCandidate(row, candidate, ownerOf));
  }

  /** Contenu du fichier du candidat connecté ; 404 s'il n'existe pas (ou plus). */
  async content(candidate: CandidateIdentity, purpose: MediaPurpose): Promise<MediaContent> {
    const storage = this.requireStorage();
    const row = ownedByCandidate(
      await this.media.find(candidate.userId, purpose),
      candidate,
      ownerOf,
    );
    const bytes = await this.guard(() => storage.get(row.storage_key));
    if (bytes === null) {
      this.logger.error(`objet de stockage absent pour une référence active (${purpose})`);
      throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    }
    return { bytes, mimeType: row.mime_type, filename: row.original_filename };
  }

  // Envoi et remplacement.

  async savePhoto(
    candidate: CandidateIdentity,
    file: UploadedMedia | undefined,
  ): Promise<PhotoView> {
    const received = this.received(file, MEDIA_LIMITS.photoMaxBytes);
    const inspected = inspectPhoto(received.buffer, received.mimetype, received.originalname);
    if (!inspected.ok) throw rejected(inspected.reason);
    const { mimeType, width, height } = inspected.value;
    // Métadonnées personnelles (EXIF, dont la position GPS) retirées des JPEG avant stockage.
    const bytes = mimeType === "image/jpeg" ? stripJpegMetadata(received.buffer) : received.buffer;
    const row = await this.replace(candidate, "PROFILE_PHOTO", bytes, {
      mimeType,
      width,
      height,
      originalFilename: null,
    });
    return photoView(row);
  }

  async saveCv(candidate: CandidateIdentity, file: UploadedMedia | undefined): Promise<CvView> {
    const received = this.received(file, MEDIA_LIMITS.cvMaxBytes);
    const inspected = inspectPdf(received.buffer, received.mimetype, received.originalname);
    if (!inspected.ok) throw rejected(inspected.reason);
    const row = await this.replace(candidate, "CV_PDF", received.buffer, {
      mimeType: inspected.value.mimeType,
      width: null,
      height: null,
      originalFilename: sanitizePdfFilename(received.originalname),
    });
    return cvView(row);
  }

  // Suppression.

  async remove(candidate: CandidateIdentity, purpose: MediaPurpose): Promise<void> {
    this.requireStorage();
    const released = await this.profiles.transaction((db) =>
      this.media.remove(db, candidate.userId, purpose),
    );
    const { storage_key: storageKey } = ownedByCandidate(released, candidate, ownerOf);
    // Référence active retirée (clé mise en file dans la même transaction) : l'objet est supprimé ensuite.
    await this.discard(storageKey);
    await this.purgeReleased();
  }

  /** Supprime du stockage les objets libérés (y compris par la suppression en cascade d'un profil). */
  async purgeReleased(limit = PURGE_BATCH): Promise<void> {
    if (this.storage === null) return;
    for (const key of await this.media.releasedKeys(limit)) {
      await this.discard(key);
    }
  }

  private async replace(
    candidate: CandidateIdentity,
    purpose: MediaPurpose,
    bytes: Buffer,
    details: Omit<MediaMetadata, "storageKey" | "sizeBytes" | "sha256">,
  ): Promise<MediaRow> {
    const storage = this.requireStorage();
    if (!(await this.media.profileExists(candidate.userId))) throw profileRequired();

    const metadata: MediaMetadata = {
      ...details,
      storageKey: `candidate-media/${randomUUID()}`,
      sizeBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    await this.media.markUploadPending(metadata.storageKey);
    try {
      await storage.put(metadata.storageKey, bytes, metadata.mimeType);
    } catch (error) {
      await this.discard(metadata.storageKey);
      throw unavailable(error, this.logger);
    }

    let row: MediaRow | undefined;
    try {
      row = await this.profiles.transaction(async (db) => {
        if (!(await this.sections.lockProfile(db, candidate.userId))) throw profileRequired();
        const saved = await this.media.upsert(db, candidate.userId, purpose, metadata);
        await this.media.confirmUpload(db, metadata.storageKey);
        return saved;
      });
    } catch (error) {
      // Référence inchangée : le nouvel objet est retiré, l'ancien fichier reste actif.
      await this.discard(metadata.storageKey);
      throw error;
    }
    await this.purgeReleased();
    return ownedByCandidate(row, candidate, ownerOf);
  }

  /**
   * Supprime un objet non référencé puis sa clé de la file ; en cas d'échec, la clé reste en file.
   * Partagé avec le CV vidéo (Lot 3.E) : même stockage, même file. Un objet encore référencé — notamment le
   * fichier figé d'une candidature (Lot 3.F) après suppression du CV d'origine — est conservé : sa clé reste
   * en file et sera purgée quand plus rien ne le référencera.
   */
  async discard(storageKey: string): Promise<void> {
    try {
      if (await this.media.isReferenced(storageKey)) return;
      await this.storage?.delete(storageKey);
      await this.media.forget(storageKey);
    } catch (error) {
      this.logger.warn(
        `suppression d'objet reportée (${error instanceof Error ? redactText(error.name) : "erreur"})`,
      );
      await this.media.recordFailedAttempt(storageKey).catch(() => undefined);
    }
  }

  private received(file: UploadedMedia | undefined, maxBytes: number): UploadedMedia {
    if (file === undefined) {
      throw invalid([{ path: "file", code: "required" }]);
    }
    if (file.buffer.length === 0) {
      throw invalid([{ path: "file", code: "empty" }]);
    }
    if (file.buffer.length > maxBytes) {
      throw new ProblemException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return file;
  }

  private requireStorage(): MediaStorage {
    if (this.storage === null) {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    return this.storage;
  }

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw unavailable(error, this.logger);
    }
  }
}

function invalid(errors: ValidationIssue[]): ProblemException {
  return new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, { errors });
}

function profileRequired(): ProblemException {
  return new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
    errors: [{ path: "profile", code: "required" }],
  });
}

function unavailable(error: unknown, logger: Logger): ProblemException {
  logger.error(
    `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
  );
  return new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
    errors: [{ path: "", code: "storage_unavailable" }],
  });
}

/** Refus d'un fichier : format non pris en charge (415), contenu invalide ou incohérent (422), vide (400). */
function rejected(reason: InspectionFailure): ProblemException {
  const errors = [{ path: "file", code: reason }];
  switch (reason) {
    case "empty":
      return invalid(errors);
    case "unsupported_format":
      return new ProblemException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        ErrorCode.UNSUPPORTED_MEDIA_TYPE,
        { errors },
      );
    case "type_mismatch":
    case "invalid_content":
    case "dimensions":
      return new ProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.UNPROCESSABLE_CONTENT,
        { errors },
      );
  }
}
