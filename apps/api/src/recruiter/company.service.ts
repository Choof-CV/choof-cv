import { redactText } from "../common/errors/redaction.js";
import { createHash, randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { CandidateMediaRepository } from "../candidate-profile/candidate-media.repository.js";
import {
  CandidateMediaService,
  type UploadedMedia,
} from "../candidate-profile/candidate-media.service.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import {
  inspectPhoto,
  type InspectionFailure,
  MEDIA_LIMITS,
  stripJpegMetadata,
} from "../media/file-inspection.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { type CompanyRow, CompanyRepository, type Queryable } from "./company.repository.js";
import { type CompanyInput, type CompanyView, normalizeCompanyInput } from "./company.schemas.js";

function view(row: CompanyRow, unverifiedMax: number | null): CompanyView {
  return {
    id: row.id,
    name: row.name,
    sector: row.sector,
    city: row.city,
    sizeRange: row.size_range,
    description: row.description,
    websiteUrl: row.website_url,
    socialUrls: row.social_urls,
    logo:
      row.logo_key === null || row.logo_mime === null
        ? null
        : {
            mimeType: row.logo_mime,
            width: row.logo_width ?? 0,
            height: row.logo_height ?? 0,
            updatedAt: row.updated_at.toISOString(),
          },
    verificationStatus: row.verification_status,
    verifiedAt: row.verified_at?.toISOString() ?? null,
    // Motif d'un refus ou d'une restriction, communiqué à l'entreprise (Lot 3.K).
    verificationReason:
      row.verification_status === "REJECTED" || row.verification_status === "RESTRICTED"
        ? row.verification_reason
        : null,
    representative: {
      firstName: row.first_name,
      lastName: row.last_name,
      jobTitle: row.job_title,
      professionalEmail: row.professional_email,
      professionalPhone: row.professional_phone,
    },
    publication: {
      openOffers: row.open_offers,
      unverifiedMaxOpenOffers: row.verification_status === "VERIFIED" ? null : unverifiedMax,
    },
    isRepresentative: row.is_representative,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function companyRequired(): ProblemException {
  return new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
    errors: [{ path: "company", code: "required" }],
  });
}

export function companyRestricted(): ProblemException {
  return new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, {
    errors: [{ path: "company", code: "restricted" }],
  });
}

function invalid(errors: ValidationIssue[]): ProblemException {
  return new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, { errors });
}

/**
 * Entreprise du recruteur connecté (CDC §7.1) : création par un représentant, fiche, logo, statut de
 * vérification (lecture seule ici : traité par l'administration, §10). Entreprise TOUJOURS celle du compte de la
 * session. Logo : même stockage privé et même cohérence base / stockage que la photo du candidat (Lot 3.D).
 */
@Injectable()
export class CompanyService {
  private readonly logger = new Logger(CompanyService.name);

  constructor(
    @Inject(CompanyRepository) private readonly companies: CompanyRepository,
    @Inject(CandidateMediaRepository) private readonly mediaRepository: CandidateMediaRepository,
    @Inject(CandidateMediaService) private readonly media: CandidateMediaService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
  ) {}

  async get(recruiter: RecruiterIdentity): Promise<CompanyView | null> {
    const row = await this.companies.find(recruiter.userId);
    return row === undefined ? null : view(row, await this.companies.unverifiedMaxOpenOffers());
  }

  /** Entreprise du recruteur, obligatoire pour les offres et les candidatures (409 `company.required`). */
  async requireCompanyId(
    recruiter: RecruiterIdentity,
    db?: Queryable,
    lock = false,
  ): Promise<string> {
    const companyId = await this.companies.companyIdOf(recruiter.userId, db, lock);
    if (companyId === undefined) throw companyRequired();
    return companyId;
  }

  /**
   * Entreprise du recruteur pour une action SORTANTE (publication ou réactivation d'offre, invitation, conversation,
   * fil des talents) : refusée ou restreinte par l'administration (Lot 3.K, §7.1, §10) → 403 `company.restricted`.
   */
  async requireActiveCompanyId(
    recruiter: RecruiterIdentity,
    db?: Queryable,
    lock = false,
  ): Promise<string> {
    const companyId = await this.requireCompanyId(recruiter, db, lock);
    await this.assertNotRestricted(companyId, db);
    return companyId;
  }

  /** 403 `company.restricted` si l'entreprise est refusée ou restreinte. */
  /** État de vérification de l'entreprise (PENDING, VERIFIED, REJECTED, RESTRICTED). */
  async verificationStatus(companyId: string, db?: Queryable): Promise<string | undefined> {
    return this.companies.verificationStatusOf(companyId, db);
  }

  async assertNotRestricted(companyId: string, db?: Queryable): Promise<void> {
    const status = await this.companies.verificationStatusOf(companyId, db);
    if (status === "REJECTED" || status === "RESTRICTED") throw companyRestricted();
  }

  /** Création (le recruteur en devient le représentant) ; une seule entreprise par recruteur au MVP. */
  async create(recruiter: RecruiterIdentity, input: CompanyInput): Promise<CompanyView> {
    try {
      await this.companies.transaction(async (db) => {
        await this.checkReferences(db, input);
        if ((await this.companies.companyIdOf(recruiter.userId, db)) !== undefined) {
          throw companyExists();
        }
        await this.companies.create(db, recruiter.userId, normalizeCompanyInput(input));
      });
    } catch (error) {
      // Deux créations simultanées : l'index unique (un recruteur = une entreprise) tranche.
      if ((error as { code?: unknown }).code === "23505") throw companyExists();
      throw error;
    }
    return this.mustGet(recruiter);
  }

  async update(recruiter: RecruiterIdentity, input: CompanyInput): Promise<CompanyView> {
    await this.companies.transaction(async (db) => {
      const companyId = await this.requireCompanyId(recruiter, db, true);
      // Fiche et représentant : modifiés par le représentant seulement (collègues invités : lecture).
      if (!(await this.mustGet(recruiter)).isRepresentative) {
        throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, {
          errors: [{ path: "company", code: "not_representative" }],
        });
      }
      await this.checkReferences(db, input);
      await this.companies.update(db, companyId, recruiter.userId, normalizeCompanyInput(input));
    });
    return this.mustGet(recruiter);
  }

  // Logo.

  async saveLogo(
    recruiter: RecruiterIdentity,
    file: UploadedMedia | undefined,
  ): Promise<CompanyView> {
    const storage = this.requireStorage();
    await this.requireCompanyId(recruiter);
    if (file === undefined) throw invalid([{ path: "file", code: "required" }]);
    if (file.buffer.length === 0) throw invalid([{ path: "file", code: "empty" }]);
    if (file.buffer.length > MEDIA_LIMITS.photoMaxBytes) {
      throw new ProblemException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.PAYLOAD_TOO_LARGE);
    }
    const inspected = inspectPhoto(file.buffer, file.mimetype, file.originalname);
    if (!inspected.ok) throw rejected(inspected.reason);
    const { mimeType, width, height } = inspected.value;
    const bytes = mimeType === "image/jpeg" ? stripJpegMetadata(file.buffer) : file.buffer;
    const logo = {
      storageKey: `candidate-media/${randomUUID()}`,
      mimeType,
      sizeBytes: bytes.length,
      width,
      height,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    // Même ordre que le Lot 3.D : clé « en attente », objet écrit, référence en transaction, ancien objet ensuite.
    await this.mediaRepository.markUploadPending(logo.storageKey);
    try {
      await storage.put(logo.storageKey, bytes, mimeType);
    } catch (error) {
      await this.media.discard(logo.storageKey);
      throw unavailable(error, this.logger);
    }
    try {
      await this.companies.transaction(async (db) => {
        const companyId = await this.requireCompanyId(recruiter, db, true);
        await this.companies.setLogo(db, companyId, logo);
        await this.mediaRepository.confirmUpload(db, logo.storageKey);
      });
    } catch (error) {
      await this.media.discard(logo.storageKey);
      throw error;
    }
    await this.media.purgeReleased();
    return this.mustGet(recruiter);
  }

  async removeLogo(recruiter: RecruiterIdentity): Promise<void> {
    this.requireStorage();
    const released = await this.companies.transaction(async (db) => {
      const companyId = await this.requireCompanyId(recruiter, db, true);
      return this.companies.removeLogo(db, companyId);
    });
    if (released === null) throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    await this.media.discard(released);
    await this.media.purgeReleased();
  }

  async logo(recruiter: RecruiterIdentity): Promise<{ bytes: Buffer; mimeType: string }> {
    const storage = this.requireStorage();
    const row = await this.companies.find(recruiter.userId);
    if (row === undefined) throw companyRequired();
    if (row.logo_key === null || row.logo_mime === null) {
      throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    }
    let bytes: Buffer | null;
    try {
      bytes = await storage.get(row.logo_key);
    } catch (error) {
      throw unavailable(error, this.logger);
    }
    if (bytes === null) throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    return { bytes, mimeType: row.logo_mime };
  }

  private async mustGet(recruiter: RecruiterIdentity): Promise<CompanyView> {
    const company = await this.get(recruiter);
    if (company === null) throw companyRequired();
    return company;
  }

  private async checkReferences(db: Queryable, input: CompanyInput): Promise<void> {
    const issues: ValidationIssue[] = [];
    if (!(await this.companies.isActiveSector(db, input.sectorId))) {
      issues.push({ path: "sectorId", code: "unknown_or_inactive" });
    }
    if (!(await this.companies.isActiveCity(db, input.cityId))) {
      issues.push({ path: "cityId", code: "unknown_or_inactive" });
    }
    if (issues.length > 0) throw invalid(issues);
  }

  private requireStorage(): MediaStorage {
    if (this.storage === null) {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    return this.storage;
  }
}

function companyExists(): ProblemException {
  return new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
    errors: [{ path: "company", code: "company_exists" }],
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
        {
          errors,
        },
      );
  }
}
