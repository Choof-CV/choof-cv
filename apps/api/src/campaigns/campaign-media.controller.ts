import { HLS_CONTENT_TYPE } from "../media/streams/streams.service.js";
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
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FileFieldsInterceptor, FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import type { UploadedMedia } from "../candidate-profile/candidate-media.service.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { MEDIA_LIMITS } from "../media/file-inspection.js";
import { VIDEO_MAX_BYTES } from "../media/video-inspection.js";
import {
  type CampaignMediaPart,
  type CampaignMediaReader,
  CampaignMediaService,
  type UploadedCampaignVideo,
} from "./campaign-media.service.js";

/** Multipart : exactement une image (`image`), aucun autre champ. */
const imageUpload = FileInterceptor("image", {
  limits: { fileSize: MEDIA_LIMITS.photoMaxBytes, files: 1, fields: 0, parts: 1, headerPairs: 20 },
} as Parameters<typeof FileInterceptor>[1]);
/** Multipart : exactement une vidéo (`video`) et sa miniature (`thumbnail`), aucun autre champ. */
const videoUpload = FileFieldsInterceptor(
  [
    { name: "video", maxCount: 1 },
    { name: "thumbnail", maxCount: 1 },
  ],
  {
    limits: { fileSize: VIDEO_MAX_BYTES, files: 2, fields: 0, parts: 2, headerPairs: 20 },
    defParamCharset: "utf8",
  } as Parameters<typeof FileFieldsInterceptor>[1],
);
const PARTS = ["image", "video", "thumbnail"] as const;

/** Fichier privé : entier, ou plage d'octets (206) pour la lecture progressive de la vidéo. */
async function stream(
  service: CampaignMediaService,
  reader: CampaignMediaReader,
  id: string,
  part: string,
  range: string | undefined,
  response: Response,
): Promise<StreamableFile> {
  if (!(PARTS as readonly string[]).includes(part)) {
    throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
  }
  const content = await service.read(reader, id, part as CampaignMediaPart, range);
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

const partParam = new ParseUUIDPipe();

/** Médias de ses annonces (CDC §7.5) : envoi, retrait (brouillon seulement), aperçu. */
@ApiTags("campaigns")
@Controller("recruiter/campaigns")
@RecruiterOnly()
export class RecruiterCampaignMediaController {
  constructor(@Inject(CampaignMediaService) private readonly media: CampaignMediaService) {}

  @Put(":id/image")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseInterceptors(imageUpload)
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    description: "Image JPEG, PNG ou WebP, 5 Mio au plus",
    schema: {
      type: "object",
      required: ["image"],
      properties: { image: { type: "string", format: "binary" } },
    },
  })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Image enregistrée" })
  async saveImage(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", partParam) id: string,
    @UploadedFile() file: UploadedMedia | undefined,
  ): Promise<void> {
    await this.media.saveImage(recruiter.userId, id, file);
  }

  @Delete(":id/image")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeImage(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", partParam) id: string,
  ): Promise<void> {
    await this.media.removeImage(recruiter.userId, id);
  }

  @Put(":id/video")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseInterceptors(videoUpload)
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    description: "Vidéo verticale 9:16 (MP4 ou MOV, 100 Mio au plus) et sa miniature",
    schema: {
      type: "object",
      required: ["video", "thumbnail"],
      properties: {
        video: { type: "string", format: "binary" },
        thumbnail: { type: "string", format: "binary" },
      },
    },
  })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Vidéo enregistrée, en traitement" })
  async saveVideo(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", partParam) id: string,
    @UploadedFiles() files: UploadedCampaignVideo | undefined,
  ): Promise<void> {
    await this.media.saveVideo(recruiter.userId, id, files);
  }

  @Delete(":id/video")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeVideo(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", partParam) id: string,
  ): Promise<void> {
    await this.media.removeVideo(recruiter.userId, id);
  }

  @Get(":id/media/:part")
  @Header("Cache-Control", "private, no-store")
  @Header("Accept-Ranges", "bytes")
  read(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", partParam) id: string,
    @Param("part") part: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return stream(
      this.media,
      { kind: "owner", userId: recruiter.userId },
      id,
      part,
      range,
      response,
    );
  }

  /** Streaming adaptatif (HLS) de la vidéo : liste principale, liens signés ; 404 sans streaming. */
  @Get(":id/media/video/stream.m3u8")
  @Header("Cache-Control", "private, no-store")
  async playlist(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", partParam) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const playlist = await this.media.stream({ kind: "owner", userId: recruiter.userId }, id);
    response.type(HLS_CONTENT_TYPE);
    return playlist;
  }
}

/** Médias d'une annonce montrée au candidat (mêmes règles de ciblage que le fil). */
@ApiTags("campaigns")
@Controller("candidate/campaigns")
@CandidateOnly()
export class CandidateCampaignMediaController {
  constructor(@Inject(CampaignMediaService) private readonly media: CampaignMediaService) {}

  @Get(":id/media/:part")
  @Header("Cache-Control", "private, no-store")
  @Header("Accept-Ranges", "bytes")
  read(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", partParam) id: string,
    @Param("part") part: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return stream(
      this.media,
      { kind: "candidate", userId: candidate.userId },
      id,
      part,
      range,
      response,
    );
  }

  /** Streaming adaptatif (HLS) de la vidéo : liste principale, liens signés ; 404 sans streaming. */
  @Get(":id/media/video/stream.m3u8")
  @Header("Cache-Control", "private, no-store")
  async playlist(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", partParam) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const playlist = await this.media.stream({ kind: "candidate", userId: candidate.userId }, id);
    response.type(HLS_CONTENT_TYPE);
    return playlist;
  }
}

/** Médias d'une annonce pour la modération. */
@ApiTags("campaigns")
@Controller("admin/campaigns")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminCampaignMediaController {
  constructor(@Inject(CampaignMediaService) private readonly media: CampaignMediaService) {}

  @Get(":id/media/:part")
  @Header("Cache-Control", "private, no-store")
  @Header("Accept-Ranges", "bytes")
  read(
    @Param("id", partParam) id: string,
    @Param("part") part: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return stream(this.media, { kind: "staff" }, id, part, range, response);
  }
}
