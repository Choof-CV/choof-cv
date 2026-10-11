import {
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
  Query,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { ApiProduces, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { pageOnlyQuerySchema } from "../candidate-jobs/candidate-jobs.schemas.js";
import { PAGE_DEFAULT, PAGE_MAX, pageSchema } from "../candidate-jobs/pagination.js";
import { WORK_TYPES } from "../candidate-profile/candidate-profile.schemas.js";
import { LANGUAGE_LEVELS } from "../candidate-profile/candidate-sections.schemas.js";
import {
  subtitlesViewSchema,
  type VideoCvSubtitles,
} from "../candidate-profile/candidate-video.schemas.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PHOTO_TYPES } from "../media/file-inspection.js";
import { HLS_CONTENT_TYPE } from "../media/streams/streams.service.js";
import { VIDEO_TYPES } from "../media/video-inspection.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  candidateFavoriteSchema,
  type CandidateFavoriteView,
  discoveryCandidateDetailSchema,
  type DiscoveryCandidateDetailView,
  discoveryCandidateSchema,
  type DiscoveryCandidateView,
  discoveryQuerySchema,
} from "./recruiter-discovery.schemas.js";
import { RecruiterDiscoveryService } from "./recruiter-discovery.service.js";

const NO_STORE = "private, no-store";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string, status: number = HttpStatus.OK) =>
  ApiResponse({ status, description, schema: zodToOpenApi(schema) });
const query = (name: string, schema: Record<string, unknown>, description?: string) =>
  ApiQuery({ name, required: false, schema, description });
const uuid = { type: "string", format: "uuid" };
const pageParams = [
  query("cursor", { type: "string" }, "Curseur opaque `nextCursor` de la page précédente"),
  query("limit", { type: "integer", minimum: 1, maximum: PAGE_MAX, default: PAGE_DEFAULT }),
];
const apply =
  (decorators: MethodDecorator[]) =>
  (target: object, key: string | symbol, descriptor: PropertyDescriptor) => {
    for (const decorator of decorators) decorator(target, key, descriptor);
  };
const notFound = problem(
  HttpStatus.NOT_FOUND,
  "NOT_FOUND : candidat absent, CV vidéo non publié ou profil non visible par l'entreprise",
);

/**
 * Fil de découverte des candidats (`/v1/recruiter/candidates`, CDC §7.2, §7.3) : CV vidéo publiés des candidats
 * visibles par l'entreprise du recruteur, recherche, filtres, détail, lecture privée, favoris. Le candidat est
 * désigné par l'identifiant de son CV vidéo publié ; jamais de coordonnées.
 */
@ApiTags("recruiter")
@Controller("recruiter")
@RecruiterOnly()
@problem(HttpStatus.CONFLICT, "CONFLICT : entreprise à créer d'abord (company.required)")
export class RecruiterDiscoveryController {
  constructor(
    @Inject(RecruiterDiscoveryService) private readonly discovery: RecruiterDiscoveryService,
  ) {}

  @Get("candidates")
  @Header("Cache-Control", NO_STORE)
  @apply([
    query(
      "q",
      { type: "string", minLength: 2, maxLength: 64 },
      "Mot-clé : titre, CV vidéo, métier, compétences",
    ),
    query("occupationId", uuid, "Métier, ou famille de métiers (inclut ses métiers)"),
    query(
      "skillIds",
      { type: "string" },
      "Compétences exigées, séparées par des virgules (5 au plus)",
    ),
    query("cityId", uuid),
    query("regionId", uuid, "Région de la ville ou de la zone de mobilité"),
    query("minExperienceYears", { type: "integer", minimum: 0, maximum: 50 }),
    query("maxExperienceYears", { type: "integer", minimum: 0, maximum: 50 }),
    query("immediateOnly", { type: "boolean" }),
    query(
      "includeSeen",
      { type: "boolean" },
      "Inclure les profils déjà vus souvent (anti-répétition, O-051)",
    ),
    query(
      "availableBy",
      { type: "string", format: "date" },
      "Disponible au plus tard à cette date",
    ),
    query("workType", { type: "string", enum: [...WORK_TYPES] }),
    query("languageId", uuid),
    query("languageMinLevel", { type: "string", enum: [...LANGUAGE_LEVELS] }),
    query("educationLevelId", uuid, "Niveau d'études minimum"),
    ...pageParams,
  ])
  @ok(
    pageSchema(discoveryCandidateSchema),
    "Candidats visibles, CV vidéo les plus récemment publiés d'abord",
  )
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED : paramètre invalide ou inconnu")
  async search(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(discoveryQuerySchema))
    filters: z.output<typeof discoveryQuerySchema>,
  ): Promise<{ items: DiscoveryCandidateView[]; nextCursor: string | null }> {
    return this.discovery.search(recruiter, filters);
  }

  @Get("candidates/:videoCvId")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ candidate: discoveryCandidateDetailSchema }),
    "Profil complet du candidat (sans coordonnées)",
  )
  @notFound
  async detail(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<{ candidate: DiscoveryCandidateDetailView }> {
    return { candidate: await this.discovery.detail(recruiter, videoCvId) };
  }

  /** Lecture privée : entière (200) ou par plage (206, en-tête `Range`). */
  @Get("candidates/:videoCvId/video")
  @Header("Cache-Control", NO_STORE)
  @Header("Accept-Ranges", "bytes")
  @ApiProduces(...VIDEO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Vidéo entière" })
  @ApiResponse({
    status: HttpStatus.PARTIAL_CONTENT,
    description: "Plage d'octets demandée (Range)",
  })
  @problem(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "Plage d'octets hors du fichier")
  @notFound
  async video(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const content = await this.discovery.video(recruiter, videoCvId, range);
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

  /** Sous-titres saisis par le candidat (§6.3) ; `null` sans sous-titres. */
  @Get("candidates/:videoCvId/subtitles")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Sous-titres du CV vidéo",
    schema: zodToOpenApi(z.object({ subtitles: subtitlesViewSchema })),
  })
  @notFound
  async subtitles(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<{ subtitles: VideoCvSubtitles | null }> {
    return { subtitles: await this.discovery.subtitles(recruiter, videoCvId) };
  }

  /** Streaming adaptatif (HLS) : liste principale, liens signés à durée limitée ; 404 sans streaming. */
  @Get("candidates/:videoCvId/video/stream.m3u8")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(HLS_CONTENT_TYPE)
  @ApiResponse({ status: HttpStatus.OK, description: "Liste principale HLS" })
  @notFound
  async stream(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const playlist = await this.discovery.stream(recruiter, videoCvId);
    response.type(HLS_CONTENT_TYPE);
    return playlist;
  }

  @Get("candidates/:videoCvId/thumbnail")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Miniature du CV vidéo" })
  @notFound
  async thumbnail(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<StreamableFile> {
    const content = await this.discovery.thumbnail(recruiter, videoCvId);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  @Get("candidates/:videoCvId/photo")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Photo de profil du candidat" })
  @notFound
  async photo(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<StreamableFile> {
    const content = await this.discovery.photo(recruiter, videoCvId);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  /** Idempotent : 201 à l'ajout, 200 si le candidat était déjà enregistré. */
  @Post("candidates/:videoCvId/favorite")
  @ok(
    z.object({ favorite: z.object({ videoCvId: z.uuid(), createdAt: z.string() }) }),
    "Candidat enregistré",
    HttpStatus.CREATED,
  )
  @ok(
    z.object({ favorite: z.object({ videoCvId: z.uuid(), createdAt: z.string() }) }),
    "Candidat déjà enregistré (aucun changement)",
  )
  @notFound
  async addFavorite(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ favorite: { videoCvId: string; createdAt: string } }> {
    const { created, favorite } = await this.discovery.addFavorite(recruiter, videoCvId);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return { favorite };
  }

  /** Idempotent : 204 même si le candidat n'était pas enregistré. */
  @Delete("candidates/:videoCvId/favorite")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Favori retiré (ou absent)" })
  async removeFavorite(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<void> {
    await this.discovery.removeFavorite(recruiter, videoCvId);
  }

  /** « Ignorer » (§7.2, Lot 10) : le candidat sort du fil du recruteur ; idempotent (204). */
  @Post("candidates/:videoCvId/dismiss")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Profil ignoré" })
  @notFound
  async dismiss(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<void> {
    await this.discovery.dismiss(recruiter, videoCvId);
  }

  /** Rétablit un profil ignoré ; idempotent (204). */
  @Delete("candidates/:videoCvId/dismiss")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Profil rétabli (ou non ignoré)" })
  async undismiss(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<void> {
    await this.discovery.undismiss(recruiter, videoCvId);
  }

  /** Vue d'un CV vidéo dans le fil (anti-répétition, O-051). */
  @Post("candidates/:videoCvId/view")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Vue enregistrée" })
  @notFound
  async view(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<void> {
    await this.discovery.recordView(recruiter, videoCvId);
  }

  @Get("candidate-dismissals")
  @Header("Cache-Control", NO_STORE)
  @apply(pageParams)
  @ok(
    pageSchema(z.object({ candidate: discoveryCandidateSchema, dismissedAt: z.string() })),
    "Profils ignorés encore visibles, les plus récents d'abord",
  )
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED : paramètre invalide ou inconnu")
  async dismissals(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(pageOnlyQuerySchema)) page: z.output<typeof pageOnlyQuerySchema>,
  ): Promise<{
    items: { candidate: DiscoveryCandidateView; dismissedAt: string }[];
    nextCursor: string | null;
  }> {
    return this.discovery.dismissals(recruiter, page);
  }

  @Get("candidate-favorites")
  @Header("Cache-Control", NO_STORE)
  @apply(pageParams)
  @ok(
    pageSchema(candidateFavoriteSchema),
    "Candidats enregistrés encore visibles, les plus récents d'abord",
  )
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED : paramètre invalide ou inconnu")
  async favorites(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(pageOnlyQuerySchema)) page: z.output<typeof pageOnlyQuerySchema>,
  ): Promise<{ items: CandidateFavoriteView[]; nextCursor: string | null }> {
    return this.discovery.favorites(recruiter, page);
  }
}
