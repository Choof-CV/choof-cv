import { redactText } from "../common/errors/redaction.js";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type { CandidateIdentity } from "../auth/candidate-ownership.js";
import { summaryView } from "../candidate-jobs/candidate-jobs.service.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { CompanySpaceRepository } from "./company-space.repository.js";
import type { CompanySpaceView } from "./company-space.schemas.js";

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);

/**
 * Espace de l'entreprise vu par le candidat (CDC §7.1, §9.4) : fiche publique, offres disponibles et Speed
 * Meetings à venir. Entreprise refusée, restreinte, bloquée ou inconnue : 404 (sans révéler son existence).
 */
@Injectable()
export class CompanySpaceService {
  private readonly logger = new Logger(CompanySpaceService.name);

  constructor(
    @Inject(CompanySpaceRepository) private readonly spaces: CompanySpaceRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
  ) {}

  async get(candidate: CandidateIdentity, companyId: string): Promise<CompanySpaceView> {
    const row = await this.spaces.company(candidate.userId, companyId);
    if (row === undefined) throw notFound();
    const [jobs, events] = await Promise.all([
      this.spaces.openJobs(candidate.userId, companyId),
      this.spaces.upcomingEvents(candidate.userId, companyId),
    ]);
    return {
      id: row.id,
      name: row.name,
      sector: row.sector,
      city: row.city,
      sizeRange: row.size_range,
      description: row.description,
      websiteUrl: row.website_url,
      socialUrls: row.social_urls,
      verified: row.verification_status === "VERIFIED",
      logo:
        row.logo_mime === null
          ? null
          : {
              mimeType: row.logo_mime,
              width: row.logo_width ?? 0,
              height: row.logo_height ?? 0,
              updatedAt: row.updated_at.toISOString(),
            },
      jobs: { total: row.jobs_total, items: jobs.map(summaryView) },
      speedMeetings: {
        total: row.events_total,
        items: events.map((event) => ({
          id: event.id,
          status: event.status,
          title: event.title,
          urgent: event.urgent,
          mode: event.mode,
          access: event.access,
          city: event.city,
          date: event.date,
          startTime: event.start_time,
          endTime: event.end_time,
          startsAt: event.starts_at.toISOString(),
          places: event.places,
          placesLeft: event.places_left,
        })),
      },
    };
  }

  async logo(
    candidate: CandidateIdentity,
    companyId: string,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const row = await this.spaces.logo(candidate.userId, companyId);
    if (row === undefined || row.logo_key === null || row.logo_mime === null) throw notFound();
    if (this.storage === null) {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    let bytes: Buffer | null;
    try {
      bytes = await this.storage.get(row.logo_key);
    } catch (error) {
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    if (bytes === null) throw notFound();
    return { bytes, mimeType: row.logo_mime };
  }
}
