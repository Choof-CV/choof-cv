import {
  applyDecorators,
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
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiProduces, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { ErrorCode, PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PHOTO_TYPES } from "../media/file-inspection.js";
import { HLS_CONTENT_TYPE } from "../media/streams/streams.service.js";
import { VIDEO_MAX_BYTES, VIDEO_TYPES } from "../media/video-inspection.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import { CandidateVideoService, type UploadedVideoCv } from "./candidate-video.service.js";
import { VideoUploadsService } from "./video-uploads.service.js";
import {
  publicListingInputSchema,
  type VideoCvSettings,
  videoCvMetadataSchema,
  videoCvSubtitlesSchema,
  videoCvSchema,
  videoCvSettingsSchema,
  type VideoCvView,
} from "./candidate-video.schemas.js";

/**
 * Multipart : une vidéo (`video`) et sa miniature (`thumbnail`), ou bien la miniature et `uploadId` (vidéo envoyée
 * par morceaux, reprise possible : `candidate/video-uploads`). Aucun autre champ — un identifiant de candidat ou
 * de propriétaire envoyé à côté est refusé (400). Taille limitée pendant la réception (413).
 */
const upload = FileFieldsInterceptor(
  [
    { name: "video", maxCount: 1 },
    { name: "thumbnail", maxCount: 1 },
  ],
  {
    limits: { fileSize: VIDEO_MAX_BYTES, files: 2, fields: 1, parts: 3, headerPairs: 20 },
    defParamCharset: "utf8",
  } as Parameters<typeof FileFieldsInterceptor>[1],
);

/** Seul champ texte permis : `uploadId` (identifiant de session d'envoi). */
function uploadIdOf(fields: unknown): string | undefined {
  const entries = Object.entries((fields ?? {}) as Record<string, unknown>);
  if (entries.length === 0) return undefined;
  const [name, value] = entries[0] ?? [];
  const parsed = z.uuid().safeParse(value);
  if (entries.length > 1 || name !== "uploadId" || !parsed.success) {
    throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
      errors: [{ path: String(name), code: "unexpected_field" }],
    });
  }
  return parsed.data;
}

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const item = (status: number, description: string) =>
  ApiResponse({ status, description, schema: zodToOpenApi(z.object({ videoCv: videoCvSchema })) });
const filesBody = ApiBody({
  description:
    "Vidéo MP4 ou MOV verticale (100 Mio au plus, durée selon les paramètres) et miniature (JPEG, PNG, WebP)",
  schema: {
    type: "object",
    required: ["video", "thumbnail"],
    properties: {
      video: { type: "string", format: "binary" },
      thumbnail: { type: "string", format: "binary" },
    },
  },
});
const uploadErrors = applyDecorators(
  problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED (fichier absent ou vide) ; BAD_REQUEST (champ en trop)",
  ),
  problem(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE"),
  problem(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "UNSUPPORTED_MEDIA_TYPE : ni MP4 ni MOV (ou miniature non image)",
  ),
  problem(
    HttpStatus.UNPROCESSABLE_ENTITY,
    "UNPROCESSABLE_CONTENT : type trompeur, contenu invalide, durée hors limites, vidéo non verticale",
  ),
);
const notFound = problem(
  HttpStatus.NOT_FOUND,
  "NOT_FOUND : CV vidéo absent ou d'un autre candidat",
);
const conflict = (description: string) => problem(HttpStatus.CONFLICT, `CONFLICT : ${description}`);

/** Paramètres du CV vidéo (réglables par l'administration) : `/v1/candidate/video-cv-settings`. */
@ApiTags("candidate")
@Controller("candidate/video-cv-settings")
@CandidateOnly()
export class CandidateVideoSettingsController {
  constructor(@Inject(CandidateVideoService) private readonly videos: CandidateVideoService) {}

  @Get()
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Durées minimale et maximale, taille maximale",
    schema: zodToOpenApi(z.object({ settings: videoCvSettingsSchema })),
  })
  async settings(): Promise<{ settings: VideoCvSettings }> {
    return { settings: await this.videos.settings() };
  }
}

/**
 * CV vidéo du candidat connecté (`/v1/candidate/video-cvs`, CDC §6.3). Aucun identifiant de candidat : les
 * identifiants d'URL désignent un CV vidéo, cherché parmi ceux du compte de la session. Vidéo et miniature
 * privées : servies uniquement par ces routes authentifiées, jamais par une adresse publique.
 */
@ApiTags("candidate")
@Controller("candidate/video-cvs")
@CandidateOnly()
@problem(
  HttpStatus.SERVICE_UNAVAILABLE,
  "SERVICE_UNAVAILABLE : stockage indisponible ou non configuré",
)
export class CandidateVideoController {
  constructor(
    @Inject(CandidateVideoService) private readonly videos: CandidateVideoService,
    @Inject(VideoUploadsService) private readonly uploads: VideoUploadsService,
  ) {}

  @Get()
  @ApiResponse({
    status: HttpStatus.OK,
    description: "CV vidéo du candidat, le plus récent d'abord (au plus un non archivé)",
    schema: zodToOpenApi(z.object({ items: z.array(videoCvSchema) })),
  })
  async list(@CurrentCandidate() candidate: CandidateIdentity): Promise<{ items: VideoCvView[] }> {
    return { items: await this.videos.list(candidate) };
  }

  /** Enregistrement ou import : le CV vidéo est créé « en traitement ». */
  @Post()
  @UseInterceptors(upload)
  @ApiConsumes("multipart/form-data")
  @filesBody
  @item(HttpStatus.CREATED, "CV vidéo créé, en traitement (PROCESSING)")
  @uploadErrors
  @conflict(
    "profil de base à créer d'abord (profile.required), CV vidéo déjà en cours (video_exists)",
  )
  async create(
    @CurrentCandidate() candidate: CandidateIdentity,
    @UploadedFiles() files: UploadedVideoCv | undefined,
    @Body() fields: unknown,
  ): Promise<{ videoCv: VideoCvView }> {
    const uploadId = uploadIdOf(fields);
    const videoCv = await this.videos.create(
      candidate,
      await this.withUpload(candidate, files, uploadId),
    );
    if (uploadId !== undefined) await this.uploads.finish(candidate, uploadId);
    return { videoCv };
  }

  @Get(":id")
  @item(HttpStatus.OK, "CV vidéo")
  @notFound
  async get(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ videoCv: VideoCvView }> {
    return { videoCv: await this.videos.get(candidate, id) };
  }

  /** Recommencer : nouvelle vidéo (et miniature) ; l'ancienne n'est supprimée qu'après succès. */
  @Put(":id/media")
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(upload)
  @ApiConsumes("multipart/form-data")
  @filesBody
  @item(HttpStatus.OK, "Vidéo remplacée, de nouveau en traitement (publication retirée)")
  @uploadErrors
  @notFound
  @conflict("statut ne permettant pas le remplacement (invalid_status)")
  async replaceMedia(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFiles() files: UploadedVideoCv | undefined,
    @Body() fields: unknown,
  ): Promise<{ videoCv: VideoCvView }> {
    const uploadId = uploadIdOf(fields);
    const videoCv = await this.videos.replaceMedia(
      candidate,
      id,
      await this.withUpload(candidate, files, uploadId),
    );
    if (uploadId !== undefined) await this.uploads.finish(candidate, uploadId);
    return { videoCv };
  }

  /** Vidéo envoyée par morceaux : reconstituée à la place du fichier `video` (jamais les deux). */
  private async withUpload(
    candidate: CandidateIdentity,
    files: UploadedVideoCv | undefined,
    uploadId: string | undefined,
  ): Promise<UploadedVideoCv | undefined> {
    if (uploadId === undefined) return files;
    if (files?.video !== undefined) {
      throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
        errors: [{ path: "uploadId", code: "video_and_upload" }],
      });
    }
    return { ...files, video: [await this.uploads.assemble(candidate, uploadId)] };
  }

  /** PUT : titre, catégorie métier et compétences (remplacement complet). */
  @Put(":id/metadata")
  @ApiBody({ schema: zodToOpenApi(videoCvMetadataSchema) })
  @item(HttpStatus.OK, "Métadonnées enregistrées")
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED (champ invalide ou inconnu, référentiel inconnu ou inactif)",
  )
  @notFound
  @conflict("CV archivé (invalid_status) ; CV publié rendu incomplet (required)")
  async updateMetadata(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(videoCvMetadataSchema))
    body: z.output<typeof videoCvMetadataSchema>,
  ): Promise<{ videoCv: VideoCvView }> {
    return { videoCv: await this.videos.updateMetadata(candidate, id, body) };
  }

  /** PUT : sous-titres saisis ou corrigés (§6.3), remplacement complet ; liste vide : supprimés. */
  @Put(":id/subtitles")
  @ApiBody({ schema: zodToOpenApi(videoCvSubtitlesSchema) })
  @item(HttpStatus.OK, "Sous-titres enregistrés")
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED (phrase trop longue, chevauchement, durée, fin après la vidéo)",
  )
  @notFound
  @conflict("Vidéo en traitement ou refusée (invalid_status)")
  async updateSubtitles(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(videoCvSubtitlesSchema))
    body: z.output<typeof videoCvSubtitlesSchema>,
  ): Promise<{ videoCv: VideoCvView }> {
    return { videoCv: await this.videos.updateSubtitles(candidate, id, body) };
  }

  /**
   * PUT : partage dans le fil public visible sans compte (opt-in, révocable). Activer exige l'accord sur le texte
   * d'explication en vigueur (`textVersion`) ; désactiver retire la vidéo du fil immédiatement.
   */
  @Put(":id/public-listing")
  @ApiBody({ schema: zodToOpenApi(publicListingInputSchema) })
  @item(HttpStatus.OK, "Choix de partage public enregistré")
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED : corps invalide")
  @notFound
  @conflict(
    "statut ne permettant pas le partage (invalid_status) ; retiré par la modération (public_listing_blocked) ; texte d'explication périmé (text_version_outdated)",
  )
  async updatePublicListing(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(publicListingInputSchema))
    body: z.output<typeof publicListingInputSchema>,
  ): Promise<{ videoCv: VideoCvView }> {
    return { videoCv: await this.videos.updatePublicListing(candidate, id, body) };
  }

  @Post(":id/publish")
  @HttpCode(HttpStatus.OK)
  @item(HttpStatus.OK, "CV vidéo publié")
  @notFound
  @conflict(
    "brouillon traité requis (invalid_status) ; titre, catégorie ou compétences manquants (required)",
  )
  async publish(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ videoCv: VideoCvView }> {
    return { videoCv: await this.videos.publish(candidate, id) };
  }

  @Post(":id/archive")
  @HttpCode(HttpStatus.OK)
  @item(HttpStatus.OK, "CV vidéo archivé")
  @notFound
  @conflict("statut ne permettant pas l'archivage (invalid_status)")
  async archive(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ videoCv: VideoCvView }> {
    return { videoCv: await this.videos.archive(candidate, id) };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "CV vidéo et fichiers supprimés" })
  @notFound
  async remove(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.videos.remove(candidate, id);
  }

  @Get(":id/thumbnail")
  @Header("Cache-Control", "private, no-store")
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Miniature" })
  @notFound
  async thumbnail(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const content = await this.videos.thumbnail(candidate, id);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  /** Streaming adaptatif (HLS) : liste principale, liens signés à durée limitée ; 404 sans streaming. */
  @Get(":id/video/stream.m3u8")
  @Header("Cache-Control", "private, no-store")
  @ApiProduces(HLS_CONTENT_TYPE)
  @ApiResponse({ status: HttpStatus.OK, description: "Liste principale HLS" })
  async stream(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const playlist = await this.videos.stream(candidate, id);
    response.type(HLS_CONTENT_TYPE);
    return playlist;
  }

  /** Lecture privée : réponse entière (200) ou partielle (206, en-tête `Range`), pour les lecteurs vidéo. */
  @Get(":id/video")
  @Header("Cache-Control", "private, no-store")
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
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const content = await this.videos.video(candidate, id, range);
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
}
