import {
  Controller,
  Get,
  Header,
  Headers,
  HttpStatus,
  Inject,
  Ip,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { ApiProduces, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { TelemetryLimiter } from "../analytics/telemetry.controller.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import {
  subtitlesViewSchema,
  type VideoCvSubtitles,
} from "../candidate-profile/candidate-video.schemas.js";
import { ErrorCode, PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PHOTO_TYPES } from "../media/file-inspection.js";
import { HLS_CONTENT_TYPE } from "../media/streams/streams.service.js";
import { VIDEO_TYPES } from "../media/video-inspection.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  publicTalentSchema,
  type PublicTalentView,
  TALENTS_PAGE_DEFAULT,
  TALENTS_PAGE_MAX,
  talentsQuerySchema,
} from "./talents.schemas.js";
import { TalentsService } from "./talents.service.js";

const NO_STORE = "no-store";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const notFound = problem(
  HttpStatus.NOT_FOUND,
  "NOT_FOUND : CV vidéo absent ou plus partagé dans le fil public",
);
const tooMany = problem(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_REQUESTS : trop de requêtes");

/**
 * Fil public des CV vidéo (`/v1/talents`), ouvert SANS session : uniquement les vidéos que le candidat a choisi de
 * partager publiquement (opt-in), avec une présentation professionnelle réduite (prénom, titre, métier, ville,
 * disponibilité ; jamais de nom de famille, de photo, de coordonnées ni de CV PDF). Débit limité par adresse et
 * pour l'ensemble du processus, contre l'aspiration des profils ; l'adresse n'est jamais enregistrée.
 */
@ApiTags("talents")
@Controller("talents")
@tooMany
export class TalentsController {
  /** Pages du fil : un défilement normal en demande quelques-unes par minute. */
  private readonly pages = new TelemetryLimiter(60, 6_000);
  /** Fichiers (vidéo par plages, miniature, sous-titres, liste HLS). */
  private readonly media = new TelemetryLimiter(600, 60_000);

  constructor(@Inject(TalentsService) private readonly talents: TalentsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ApiQuery({ name: "cursor", required: false, schema: { type: "string" } })
  @ApiQuery({
    name: "limit",
    required: false,
    schema: {
      type: "integer",
      minimum: 1,
      maximum: TALENTS_PAGE_MAX,
      default: TALENTS_PAGE_DEFAULT,
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "CV vidéo partagés publiquement, les plus récemment publiés d'abord",
    schema: zodToOpenApi(pageSchema(publicTalentSchema)),
  })
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED : paramètre invalide ou inconnu")
  async search(
    @Ip() ip: string,
    @Query(new ZodValidationPipe(talentsQuerySchema)) query: z.output<typeof talentsQuerySchema>,
  ): Promise<{ items: PublicTalentView[]; nextCursor: string | null }> {
    this.limit(this.pages, ip);
    return this.talents.search(query);
  }

  /** Lecture progressive : entière (200) ou par plage (206, en-tête `Range`). */
  @Get(":videoCvId/video")
  @Header("Cache-Control", NO_STORE)
  @Header("Accept-Ranges", "bytes")
  @ApiProduces(...VIDEO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Vidéo entière" })
  @ApiResponse({ status: HttpStatus.PARTIAL_CONTENT, description: "Plage d'octets demandée" })
  @problem(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "Plage d'octets hors du fichier")
  @notFound
  async video(
    @Ip() ip: string,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    this.limit(this.media, ip);
    const content = await this.talents.video(videoCvId, range);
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

  /** Streaming adaptatif (HLS) : liste principale, morceaux par liens signés ; 404 sans streaming. */
  @Get(":videoCvId/video/stream.m3u8")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(HLS_CONTENT_TYPE)
  @ApiResponse({ status: HttpStatus.OK, description: "Liste principale HLS" })
  @notFound
  async stream(
    @Ip() ip: string,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    this.limit(this.media, ip);
    const playlist = await this.talents.stream(videoCvId);
    response.type(HLS_CONTENT_TYPE);
    return playlist;
  }

  @Get(":videoCvId/thumbnail")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Miniature du CV vidéo" })
  @notFound
  async thumbnail(
    @Ip() ip: string,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<StreamableFile> {
    this.limit(this.media, ip);
    const content = await this.talents.thumbnail(videoCvId);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  /** Sous-titres saisis par le candidat (§6.3) ; `null` sans sous-titres. */
  @Get(":videoCvId/subtitles")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Sous-titres du CV vidéo",
    schema: zodToOpenApi(z.object({ subtitles: subtitlesViewSchema })),
  })
  @notFound
  async subtitles(
    @Ip() ip: string,
    @Param("videoCvId", ParseUUIDPipe) videoCvId: string,
  ): Promise<{ subtitles: VideoCvSubtitles | null }> {
    this.limit(this.media, ip);
    return { subtitles: await this.talents.subtitles(videoCvId) };
  }

  private limit(limiter: TelemetryLimiter, ip: string): void {
    if (!limiter.allow(ip)) {
      throw new ProblemException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.TOO_MANY_REQUESTS);
    }
  }
}
