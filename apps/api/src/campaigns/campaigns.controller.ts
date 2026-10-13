import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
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
const envelope = z.object({ campaign: campaignViewSchema });
const ok = (s: z.ZodType, status = 200) => ApiResponse({ status, schema: zodToOpenApi(s) });
@ApiTags("campaigns")
@Controller("recruiter/campaigns")
@RecruiterOnly()
export class RecruiterCampaignsController {
  constructor(@Inject(CampaignsService) private readonly service: CampaignsService) {}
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
  constructor(@Inject(CampaignsService) private readonly service: CampaignsService) {}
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
  constructor(@Inject(CampaignsService) private readonly service: CampaignsService) {}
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
