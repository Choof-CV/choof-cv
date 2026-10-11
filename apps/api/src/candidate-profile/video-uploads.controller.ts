import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { ApiBody, ApiConsumes, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { VIDEO_MAX_BYTES } from "../media/video-inspection.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import {
  UPLOAD_CHUNK_MAX_BYTES,
  type VideoUploadView,
  VideoUploadsService,
} from "./video-uploads.service.js";

export const videoUploadStartSchema = z.strictObject({
  sizeBytes: z.int().min(1).max(VIDEO_MAX_BYTES),
  mimeType: z.enum(["video/mp4", "video/quicktime"]),
});
const uploadSchema = z.object({
  upload: z.object({
    id: z.uuid(),
    sizeBytes: z.int(),
    receivedBytes: z.int(),
    chunkSizeBytes: z.int(),
    expiresAt: z.string(),
  }),
});

/**
 * Corps binaire brut, lu jusqu'à `limit` octets. Au-delà : la lecture s'arrête et la réponse 413 est envoyée
 * (connexion fermée ensuite par Node, sans lire le reste).
 */
function readBody(request: Request, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        request.off("data", onData);
        request.pause();
        reject(new ProblemException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.PAYLOAD_TOO_LARGE));
        return;
      }
      parts.push(chunk);
    };
    request.on("data", onData);
    request.once("end", () => resolve(Buffer.concat(parts)));
    request.once("error", reject);
  });
}

/**
 * Envoi d'une vidéo par morceaux, avec reprise (CDC §12.2) : 1. `POST` (taille et type) ; 2. `PUT …/chunks/{position}`
 * pour chaque morceau, dans l'ordre (`application/octet-stream`) ; après une coupure, `GET` donne `receivedBytes`,
 * la position où reprendre ; 3. création ou remplacement du CV vidéo avec le champ `uploadId` à la place du
 * fichier `video`.
 */
@ApiTags("candidate")
@Controller("candidate/video-uploads")
@CandidateOnly()
export class CandidateVideoUploadsController {
  constructor(@Inject(VideoUploadsService) private readonly uploads: VideoUploadsService) {}

  @Post()
  @ApiBody({ schema: zodToOpenApi(videoUploadStartSchema) })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description: "Session d'envoi ouverte (remplace la précédente)",
    schema: zodToOpenApi(uploadSchema),
  })
  async start(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(videoUploadStartSchema))
    body: z.output<typeof videoUploadStartSchema>,
  ): Promise<{ upload: VideoUploadView }> {
    return { upload: await this.uploads.start(candidate, body) };
  }

  @Get(":id")
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Avancement : `receivedBytes` = position où reprendre",
    schema: zodToOpenApi(uploadSchema),
  })
  async status(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ upload: VideoUploadView }> {
    return { upload: await this.uploads.status(candidate, id) };
  }

  @Put(":id/chunks/:position")
  @HttpCode(HttpStatus.OK)
  @ApiConsumes("application/octet-stream")
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Morceau reçu",
    schema: zodToOpenApi(uploadSchema),
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: "Position inattendue (unexpected_position) : reprendre à `receivedBytes`",
  })
  async append(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("position", new ZodValidationPipe(z.coerce.number().int().min(0).max(VIDEO_MAX_BYTES)))
    position: number,
    @Headers("content-type") contentType: string | undefined,
    @Req() request: Request,
  ): Promise<{ upload: VideoUploadView }> {
    if (contentType?.split(";")[0]?.trim() !== "application/octet-stream") {
      throw new ProblemException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, ErrorCode.HTTP_ERROR);
    }
    const bytes = await readBody(request, UPLOAD_CHUNK_MAX_BYTES);
    return { upload: await this.uploads.append(candidate, id, position, bytes) };
  }
}
