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
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { CurrentCandidate, type CandidateIdentity } from "../auth/candidate-ownership.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import { CurrentSession } from "../auth/session.guard.js";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import {
  campaignInputSchema,
  campaignsQuerySchema,
  campaignViewSchema,
  campaignStateSchema,
  campaignEventSchema,
  campaignMetricsSchema,
  campaignRemoveSchema,
} from "./campaigns.schemas.js";
import { CampaignsService } from "./campaigns.service.js";
import {
  CampaignMediaService,
  type CampaignMediaContent,
  type UploadedCampaignMedia,
} from "./campaign-media.service.js";
import { VIDEO_MAX_BYTES } from "../media/video-inspection.js";
const envelope = z.object({ campaign: campaignViewSchema });
const ok = (s: z.ZodType, status = 200) => ApiResponse({ status, schema: zodToOpenApi(s) });
const upload = FileFieldsInterceptor(
  [
    { name: "file", maxCount: 1 },
    { name: "thumbnail", maxCount: 1 },
  ],
  {
    limits: { fileSize: VIDEO_MAX_BYTES, files: 2, fields: 0, parts: 2, headerPairs: 20 },
    defParamCharset: "utf8",
  } as Parameters<typeof FileFieldsInterceptor>[1],
);
function stream(content: CampaignMediaContent, response: Response) {
  if (content.mimeType.startsWith("video/")) response.setHeader("Accept-Ranges", "bytes");
  if (content.range) {
    response.status(HttpStatus.PARTIAL_CONTENT);
    response.setHeader(
      "Content-Range",
      `bytes ${content.range.start}-${content.range.end}/${content.size}`,
    );
  }
  return new StreamableFile(content.bytes, {
    type: content.mimeType,
    length: content.bytes.length,
    disposition: "inline",
  });
}
@ApiTags("campaigns")
@Controller("recruiter/campaigns")
@RecruiterOnly()
export class RecruiterCampaignsController {
  constructor(
    @Inject(CampaignsService) private readonly service: CampaignsService,
    @Inject(CampaignMediaService) private readonly media: CampaignMediaService,
  ) {}
  @Put(":id/media")
  @Header("Cache-Control", "private, no-store")
  @UseInterceptors(upload)
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    description:
      "Brouillon seulement : image JPEG/PNG (5 Mio) ou vidéo MP4/MOV verticale (100 Mio, 1–90 s). Miniature JPEG/PNG requise sans encodeur serveur.",
    schema: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "string", format: "binary" },
        thumbnail: { type: "string", format: "binary" },
      },
    },
  })
  @ok(envelope)
  async replaceMedia(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFiles() files: UploadedCampaignMedia | undefined,
  ) {
    return { campaign: await this.media.replace(recruiter.userId, id, files) };
  }
  @Delete(":id/media")
  @Header("Cache-Control", "private, no-store")
  @ok(envelope)
  async removeMedia(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return { campaign: await this.media.remove(recruiter.userId, id) };
  }
  @Get(":id/media/content")
  @Header("Cache-Control", "private, no-store")
  @ApiResponse({ status: 200, description: "Média privé de l’entreprise" })
  @ApiResponse({ status: 206, description: "Plage d’octets vidéo" })
  async content(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return stream(
      await this.media.content({ role: "RECRUITER", userId: recruiter.userId }, id, false, range),
      response,
    );
  }
  @Get(":id/media/thumbnail")
  @Header("Cache-Control", "private, no-store")
  @ApiResponse({ status: 200, description: "Miniature privée de l’entreprise" })
  async thumbnail(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return stream(
      await this.media.content({ role: "RECRUITER", userId: recruiter.userId }, id, true),
      response,
    );
  }
  @Get()
  @Header("Cache-Control", "private, no-store")
  @ok(pageSchema(campaignViewSchema))
  list(
    @CurrentRecruiter() r: RecruiterIdentity,
    @Query(new ZodValidationPipe(campaignsQuerySchema)) q: z.output<typeof campaignsQuerySchema>,
  ) {
    return this.service.listOwned(r.userId, q);
  }
  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  @ok(envelope)
  async get(@CurrentRecruiter() r: RecruiterIdentity, @Param("id", ParseUUIDPipe) id: string) {
    return { campaign: await this.service.getOwned(r.userId, id) };
  }
  @Post()
  @ApiBody({ schema: zodToOpenApi(campaignInputSchema) })
  @ok(envelope, 201)
  async create(
    @CurrentRecruiter() r: RecruiterIdentity,
    @Body(new ZodValidationPipe(campaignInputSchema)) input: z.output<typeof campaignInputSchema>,
  ) {
    return { campaign: await this.service.create(r.userId, input) };
  }
  @Put(":id")
  @ApiBody({ schema: zodToOpenApi(campaignInputSchema) })
  @ok(envelope)
  async update(
    @CurrentRecruiter() r: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(campaignInputSchema)) input: z.output<typeof campaignInputSchema>,
  ) {
    return { campaign: await this.service.update(r.userId, id, input) };
  }
  @Post(":id/status")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(campaignStateSchema) })
  @ok(envelope)
  async state(
    @CurrentRecruiter() r: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(campaignStateSchema)) input: z.output<typeof campaignStateSchema>,
  ) {
    return { campaign: await this.service.state(r.userId, id, input.status) };
  }
  @Get(":id/metrics")
  @Header("Cache-Control", "private, no-store")
  @ok(campaignMetricsSchema)
  metrics(@CurrentRecruiter() r: RecruiterIdentity, @Param("id", ParseUUIDPipe) id: string) {
    return this.service.metrics(r.userId, id);
  }
}
@ApiTags("campaigns")
@Controller("candidate/campaigns")
@CandidateOnly()
export class CandidateCampaignsController {
  constructor(
    @Inject(CampaignsService) private readonly service: CampaignsService,
    @Inject(CampaignMediaService) private readonly media: CampaignMediaService,
  ) {}
  @Get(":id/media/content")
  @Header("Cache-Control", "private, no-store")
  @ApiResponse({ status: 200, description: "Média d’une campagne actuellement visible et ciblée" })
  @ApiResponse({ status: 206, description: "Plage d’octets vidéo" })
  async content(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return stream(
      await this.media.content({ role: "CANDIDATE", userId: candidate.userId }, id, false, range),
      response,
    );
  }
  @Get(":id/media/thumbnail")
  @Header("Cache-Control", "private, no-store")
  @ApiResponse({
    status: 200,
    description: "Miniature d’une campagne actuellement visible et ciblée",
  })
  async thumbnail(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return stream(
      await this.media.content({ role: "CANDIDATE", userId: candidate.userId }, id, true),
      response,
    );
  }
  @Get()
  @Header("Cache-Control", "private, no-store")
  @ok(pageSchema(campaignViewSchema))
  list(
    @CurrentCandidate() c: CandidateIdentity,
    @Query(new ZodValidationPipe(campaignsQuerySchema)) q: z.output<typeof campaignsQuerySchema>,
  ) {
    return this.service.feed(c.userId, q);
  }
  @Post(":id/events")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBody({ schema: zodToOpenApi(campaignEventSchema) })
  event(
    @CurrentCandidate() c: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(campaignEventSchema)) input: z.output<typeof campaignEventSchema>,
  ) {
    return this.service.event(c.userId, id, input.kind);
  }
}
@ApiTags("campaigns")
@Controller("admin/campaigns")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminCampaignsController {
  constructor(
    @Inject(CampaignsService) private readonly service: CampaignsService,
    @Inject(CampaignMediaService) private readonly media: CampaignMediaService,
  ) {}
  @Get(":id/media/content")
  @Header("Cache-Control", "private, no-store")
  @ApiResponse({ status: 200, description: "Inspection du média, y compris campagne retirée" })
  @ApiResponse({ status: 206, description: "Plage d’octets vidéo" })
  async content(
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return stream(await this.media.content({ role: "STAFF" }, id, false, range), response);
  }
  @Get(":id/media/thumbnail")
  @Header("Cache-Control", "private, no-store")
  @ApiResponse({
    status: 200,
    description: "Inspection de la miniature, y compris campagne retirée",
  })
  async thumbnail(
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return stream(await this.media.content({ role: "STAFF" }, id, true), response);
  }
  @Get()
  @Header("Cache-Control", "private, no-store")
  @ok(pageSchema(campaignViewSchema))
  list(
    @Query(new ZodValidationPipe(campaignsQuerySchema)) q: z.output<typeof campaignsQuerySchema>,
  ) {
    return this.service.listAdmin(q);
  }
  @Post(":id/remove")
  @HttpCode(HttpStatus.OK)
  @ok(envelope)
  @ApiBody({ schema: zodToOpenApi(campaignRemoveSchema) })
  async remove(
    @CurrentSession() s: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(campaignRemoveSchema)) input: z.output<typeof campaignRemoveSchema>,
  ) {
    return { campaign: await this.service.remove(s.user.id, id, input.reason) };
  }
}
