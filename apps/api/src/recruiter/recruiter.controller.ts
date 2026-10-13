import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiProduces, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { type RecruiterIdentity, CurrentRecruiter } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import {
  APPLICATION_STATUSES,
  JOB_OFFER_STATUSES,
} from "../candidate-jobs/candidate-jobs.schemas.js";
import { PAGE_DEFAULT, PAGE_MAX, pageSchema } from "../candidate-jobs/pagination.js";
import type { UploadedMedia } from "../candidate-profile/candidate-media.service.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { MEDIA_LIMITS, PDF_TYPE, PHOTO_TYPES } from "../media/file-inspection.js";
import { HLS_CONTENT_TYPE } from "../media/streams/streams.service.js";
import { VIDEO_TYPES } from "../media/video-inspection.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import { companyInputSchema, companySchema, type CompanyView } from "./company.schemas.js";
import { CompanyService } from "./company.service.js";
import {
  noteInputSchema,
  receivedApplicationDetailSchema,
  type ReceivedApplicationDetailView,
  receivedApplicationSchema,
  receivedApplicationsQuerySchema,
  type ReceivedApplicationView,
  statusInputSchema,
} from "./recruiter-applications.schemas.js";
import { RecruiterApplicationsService } from "./recruiter-applications.service.js";
import {
  jobOfferInputSchema,
  recruiterJobSchema,
  recruiterJobsQuerySchema,
  type RecruiterJobView,
} from "./recruiter-jobs.schemas.js";
import { RecruiterJobsService } from "./recruiter-jobs.service.js";

/** Réponses propres à l'entreprise : jamais de cache partagé ni conservé. */
const NO_STORE = "private, no-store";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string, status: number = HttpStatus.OK) =>
  ApiResponse({ status, description, schema: zodToOpenApi(schema) });
const pageParams = (statuses: readonly string[]) => {
  const decorators = [
    ApiQuery({ name: "status", required: false, schema: { type: "string", enum: [...statuses] } }),
    ApiQuery({ name: "cursor", required: false, schema: { type: "string" } }),
    ApiQuery({
      name: "limit",
      required: false,
      schema: { type: "integer", minimum: 1, maximum: PAGE_MAX, default: PAGE_DEFAULT },
    }),
  ];
  return (target: object, key: string | symbol, descriptor: PropertyDescriptor) => {
    for (const decorator of decorators) decorator(target, key, descriptor);
  };
};
const companyRequired = problem(
  HttpStatus.CONFLICT,
  "CONFLICT : entreprise à créer d'abord (company.required)",
);
const invalid = problem(
  HttpStatus.BAD_REQUEST,
  "VALIDATION_FAILED : champ invalide ou inconnu, référentiel inconnu ou inactif (unknown_or_inactive)",
);
const notFound = (description: string) =>
  problem(HttpStatus.NOT_FOUND, `NOT_FOUND : ${description}`);

/** `filename*` (RFC 6266 / 8187) et repli ASCII sans guillemet ni caractère non ASCII. */
function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Entreprise du recruteur connecté (`/v1/recruiter/company`, CDC §7.1) : fiche, représentant, logo, statut de
 * vérification. Aucun identifiant d'entreprise : toujours celle du compte de la session.
 */
@ApiTags("recruiter")
@Controller("recruiter/company")
@RecruiterOnly()
export class RecruiterCompanyController {
  constructor(@Inject(CompanyService) private readonly companies: CompanyService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ company: companySchema.nullable() }), "Entreprise du recruteur, ou `null`")
  async get(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
  ): Promise<{ company: CompanyView | null }> {
    return { company: await this.companies.get(recruiter) };
  }

  /** Création par le représentant (§7.1) ; une seule entreprise par recruteur. Vérification : en attente. */
  @Post()
  @ApiBody({ schema: zodToOpenApi(companyInputSchema) })
  @ok(
    z.object({ company: companySchema }),
    "Entreprise créée (vérification en attente)",
    HttpStatus.CREATED,
  )
  @invalid
  @problem(HttpStatus.CONFLICT, "CONFLICT : entreprise déjà créée (company_exists)")
  async create(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(companyInputSchema)) body: z.output<typeof companyInputSchema>,
  ): Promise<{ company: CompanyView }> {
    return { company: await this.companies.create(recruiter, body) };
  }

  @Put()
  @ApiBody({ schema: zodToOpenApi(companyInputSchema) })
  @ok(z.object({ company: companySchema }), "Entreprise modifiée")
  @invalid
  @companyRequired
  async update(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(companyInputSchema)) body: z.output<typeof companyInputSchema>,
  ): Promise<{ company: CompanyView }> {
    return { company: await this.companies.update(recruiter, body) };
  }

  @Put("logo")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: {
        fileSize: MEDIA_LIMITS.photoMaxBytes,
        files: 1,
        fields: 0,
        parts: 1,
        headerPairs: 20,
      },
    } as Parameters<typeof FileInterceptor>[1]),
  )
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    description: "Logo JPEG, PNG ou WebP, 5 Mio au plus",
    schema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string", format: "binary" } },
    },
  })
  @ok(z.object({ company: companySchema }), "Logo enregistré")
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED (fichier absent ou vide) ; BAD_REQUEST (champ en trop)",
  )
  @problem(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE")
  @problem(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_MEDIA_TYPE")
  @problem(HttpStatus.UNPROCESSABLE_ENTITY, "UNPROCESSABLE_CONTENT")
  @companyRequired
  @problem(HttpStatus.SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE : stockage indisponible")
  async saveLogo(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @UploadedFile() file: UploadedMedia | undefined,
  ): Promise<{ company: CompanyView }> {
    return { company: await this.companies.saveLogo(recruiter, file) };
  }

  @Delete("logo")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Logo supprimé" })
  @notFound("aucun logo")
  @companyRequired
  async removeLogo(@CurrentRecruiter() recruiter: RecruiterIdentity): Promise<void> {
    await this.companies.removeLogo(recruiter);
  }

  @Get("logo")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Logo" })
  @notFound("aucun logo")
  @companyRequired
  async logo(@CurrentRecruiter() recruiter: RecruiterIdentity): Promise<StreamableFile> {
    const content = await this.companies.logo(recruiter);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }
}

/**
 * Offres de l'entreprise (`/v1/recruiter/jobs`, CDC §7.4) : création (brouillon), modification, publication,
 * pause, reprise, clôture, archivage, duplication, candidatures reçues par offre et export.
 */
@ApiTags("recruiter")
@Controller("recruiter/jobs")
@RecruiterOnly()
@companyRequired
export class RecruiterJobsController {
  constructor(
    @Inject(RecruiterJobsService) private readonly jobs: RecruiterJobsService,
    @Inject(RecruiterApplicationsService)
    private readonly applications: RecruiterApplicationsService,
  ) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @pageParams(JOB_OFFER_STATUSES)
  @ok(pageSchema(recruiterJobSchema), "Offres de l'entreprise, les plus récemment créées d'abord")
  @invalid
  async list(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(recruiterJobsQuerySchema))
    query: z.output<typeof recruiterJobsQuerySchema>,
  ): Promise<{ items: RecruiterJobView[]; nextCursor: string | null }> {
    return this.jobs.list(recruiter, query);
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(jobOfferInputSchema) })
  @ok(z.object({ job: recruiterJobSchema }), "Offre créée en brouillon (DRAFT)", HttpStatus.CREATED)
  @invalid
  async create(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(jobOfferInputSchema)) body: z.output<typeof jobOfferInputSchema>,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.create(recruiter, body) };
  }

  @Get(":jobId")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ job: recruiterJobSchema }), "Offre")
  @notFound("offre absente ou d'une autre entreprise")
  async get(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.get(recruiter, jobId) };
  }

  @Put(":jobId")
  @ApiBody({ schema: zodToOpenApi(jobOfferInputSchema) })
  @ok(z.object({ job: recruiterJobSchema }), "Offre modifiée")
  @invalid
  @notFound("offre absente ou d'une autre entreprise")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : offre clôturée ou archivée (invalid_status) ; offre publiée rendue incomplète (required, past)",
  )
  async update(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
    @Body(new ZodValidationPipe(jobOfferInputSchema)) body: z.output<typeof jobOfferInputSchema>,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.update(recruiter, jobId, body) };
  }

  @Post(":jobId/publish")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ job: recruiterJobSchema }), "Offre publiée (visible des candidats)")
  @notFound("offre absente ou d'une autre entreprise")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : brouillon requis (invalid_status) ; métier, ville ou contrat manquant (required) ; date limite passée (past) ; plafond d'une entreprise non vérifiée (publication_limit)",
  )
  async publish(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.transition(recruiter, jobId, "publish") };
  }

  @Post(":jobId/pause")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ job: recruiterJobSchema }), "Offre en pause (candidatures suspendues)")
  @notFound("offre absente ou d'une autre entreprise")
  @problem(HttpStatus.CONFLICT, "CONFLICT : offre publiée requise (invalid_status)")
  async pause(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.transition(recruiter, jobId, "pause") };
  }

  @Post(":jobId/resume")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ job: recruiterJobSchema }), "Offre de nouveau publiée")
  @notFound("offre absente ou d'une autre entreprise")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : offre en pause requise (invalid_status) ; date limite passée (past) ; plafond (publication_limit)",
  )
  async resume(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.transition(recruiter, jobId, "resume") };
  }

  @Post(":jobId/close")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ job: recruiterJobSchema }), "Offre clôturée")
  @notFound("offre absente ou d'une autre entreprise")
  @problem(HttpStatus.CONFLICT, "CONFLICT : offre publiée ou en pause requise (invalid_status)")
  async close(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.transition(recruiter, jobId, "close") };
  }

  @Post(":jobId/archive")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ job: recruiterJobSchema }), "Offre archivée")
  @notFound("offre absente ou d'une autre entreprise")
  @problem(HttpStatus.CONFLICT, "CONFLICT : brouillon ou offre clôturée requis (invalid_status)")
  async archive(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.transition(recruiter, jobId, "archive") };
  }

  @Post(":jobId/duplicate")
  @ok(z.object({ job: recruiterJobSchema }), "Copie créée en brouillon", HttpStatus.CREATED)
  @notFound("offre absente ou d'une autre entreprise")
  async duplicate(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: RecruiterJobView }> {
    return { job: await this.jobs.duplicate(recruiter, jobId) };
  }

  @Get(":jobId/applications")
  @Header("Cache-Control", NO_STORE)
  @pageParams(APPLICATION_STATUSES)
  @ok(
    pageSchema(receivedApplicationSchema),
    "Candidatures reçues pour l'offre, les plus récentes d'abord",
  )
  @invalid
  @notFound("offre absente ou d'une autre entreprise")
  async applicationsForJob(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
    @Query(new ZodValidationPipe(receivedApplicationsQuerySchema))
    query: z.output<typeof receivedApplicationsQuerySchema>,
  ): Promise<{ items: ReceivedApplicationView[]; nextCursor: string | null }> {
    return this.applications.listForJob(recruiter, jobId, query);
  }

  /** Export des candidatures non retirées (§7.4) : CSV UTF-8, sans coordonnées des candidats. */
  @Get(":jobId/applications/export")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces("text/csv")
  @ApiResponse({ status: HttpStatus.OK, description: "Fichier CSV" })
  @notFound("offre absente ou d'une autre entreprise")
  async exportApplications(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<StreamableFile> {
    const csv = Buffer.from(await this.applications.exportCsv(recruiter, jobId), "utf8");
    return new StreamableFile(csv, {
      type: "text/csv; charset=utf-8",
      length: csv.length,
      disposition: attachment(`candidatures-${jobId}.csv`),
    });
  }
}

/**
 * Candidature reçue (`/v1/recruiter/applications/{id}`) : détail (profil autorisé, historique, notes), changement
 * de statut, notes internes, fichiers envoyés (vidéo en lecture progressive, miniature, CV PDF) et photo. Accès
 * limité aux candidatures des offres de l'entreprise du recruteur.
 */
@ApiTags("recruiter")
@Controller("recruiter/applications")
@RecruiterOnly()
@companyRequired
@notFound("candidature absente, d'une autre entreprise, ou retirée (fichiers)")
export class RecruiterApplicationsController {
  constructor(
    @Inject(RecruiterApplicationsService)
    private readonly applications: RecruiterApplicationsService,
  ) {}

  /** Première ouverture : « envoyée » devient « consultée ». */
  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ application: receivedApplicationDetailSchema }),
    "Candidature, profil, historique, notes",
  )
  async get(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ application: ReceivedApplicationDetailView }> {
    return { application: await this.applications.get(recruiter, id) };
  }

  @Post(":id/status")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(statusInputSchema) })
  @ok(z.object({ application: receivedApplicationDetailSchema }), "Statut modifié")
  @invalid
  @problem(HttpStatus.CONFLICT, "CONFLICT : transition non permise (invalid_transition)")
  async changeStatus(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(statusInputSchema)) body: z.output<typeof statusInputSchema>,
  ): Promise<{ application: ReceivedApplicationDetailView }> {
    return { application: await this.applications.changeStatus(recruiter, id, body.status) };
  }

  @Post(":id/notes")
  @ApiBody({ schema: zodToOpenApi(noteInputSchema) })
  @ok(
    z.object({ application: receivedApplicationDetailSchema }),
    "Note interne ajoutée (jamais visible par le candidat)",
    HttpStatus.CREATED,
  )
  @invalid
  async addNote(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(noteInputSchema)) body: z.output<typeof noteInputSchema>,
  ): Promise<{ application: ReceivedApplicationDetailView }> {
    return { application: await this.applications.addNote(recruiter, id, body.body) };
  }

  /** Streaming adaptatif (HLS) du CV vidéo envoyé : liste principale ; 404 sans streaming. */
  @Get(":id/video/stream.m3u8")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(HLS_CONTENT_TYPE)
  @ApiResponse({ status: HttpStatus.OK, description: "Liste principale HLS" })
  async stream(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const playlist = await this.applications.stream(recruiter, id);
    response.type(HLS_CONTENT_TYPE);
    return playlist;
  }

  /** CV vidéo envoyé : entier (200) ou par plage (206, en-tête `Range`). */
  @Get(":id/video")
  @Header("Cache-Control", NO_STORE)
  @Header("Accept-Ranges", "bytes")
  @ApiProduces(...VIDEO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Vidéo entière" })
  @ApiResponse({
    status: HttpStatus.PARTIAL_CONTENT,
    description: "Plage d'octets demandée (Range)",
  })
  @problem(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "Plage d'octets hors du fichier")
  @problem(HttpStatus.SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE : stockage indisponible")
  async video(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const content = await this.applications.video(recruiter, id, range);
    if (content.range !== null) {
      response.status(HttpStatus.PARTIAL_CONTENT);
      response.setHeader(
        "Content-Range",
        `bytes ${String(content.range.start)}-${String(content.range.end)}/${String(content.size)}`,
      );
    }
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  @Get(":id/thumbnail")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Miniature du CV vidéo envoyé" })
  async thumbnail(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const content = await this.applications.thumbnail(recruiter, id);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  @Get(":id/cv")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(PDF_TYPE)
  @ApiResponse({ status: HttpStatus.OK, description: "CV PDF joint (pièce jointe)" })
  async cv(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const content = await this.applications.cv(recruiter, id);
    return new StreamableFile(content.bytes, {
      type: PDF_TYPE,
      length: content.bytes.length,
      disposition: attachment(content.filename),
    });
  }

  @Get(":id/photo")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Photo de profil actuelle du candidat" })
  async photo(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const content = await this.applications.photo(recruiter, id);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }
}
