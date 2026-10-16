import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { pageOnlyQuerySchema, type PageQuery } from "../candidate-jobs/candidate-jobs.schemas.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import { discoveryCandidateSchema } from "../recruiter/recruiter-discovery.schemas.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import { TeamService } from "./team.service.js";

export const teamInviteSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  language: z.enum(["fr", "ar"]).default("fr"),
});
export const teamShareSchema = z.strictObject({
  note: z
    .string()
    .trim()
    .max(1000)

    .nullable()
    .default(null),
});
const invitationSchema = z.object({
  id: z.uuid(),
  companyName: z.string(),
  email: z.email(),
  status: z.enum(["PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"]),
  createdAt: z.string(),
  expiresAt: z.string(),
  delivery: z.enum(["SENT", "PENDING"]),
});
const overviewSchema = z.object({
  team: z
    .object({
      companyName: z.string(),
      role: z.enum(["OWNER", "MEMBER"]),
      members: z.array(
        z.object({ userId: z.uuid(), name: z.string(), role: z.enum(["OWNER", "MEMBER"]) }),
      ),
      invitations: z.array(invitationSchema),
    })
    .nullable(),
  received: z.array(invitationSchema),
});
const shareSchema = z.object({
  id: z.uuid(),
  candidate: discoveryCandidateSchema,
  note: z.string().nullable(),
  sharedBy: z.string(),
  sharedAt: z.string(),
  canRemove: z.boolean(),
});
const ok = (schema: z.ZodType, status = 200) =>
  ApiResponse({ status, schema: zodToOpenApi(schema) });
const invitationResponse = z.object({ invitation: invitationSchema });

@ApiTags("recruiter-team")
@Controller("recruiter")
@RecruiterOnly()
export class TeamController {
  constructor(@Inject(TeamService) private readonly team: TeamService) {}
  @Header("Cache-Control", "private, no-store")
  @Get("team")
  @ok(overviewSchema)
  overview(@CurrentRecruiter() recruiter: RecruiterIdentity) {
    return this.team.overview(recruiter);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("team/invitations")
  @ApiBody({ schema: zodToOpenApi(teamInviteSchema) })
  @ok(invitationResponse, 201)
  invite(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(teamInviteSchema)) input: z.output<typeof teamInviteSchema>,
  ) {
    return this.team.invite(recruiter, input);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("team/invitations/:id/resend")
  @HttpCode(200)
  @ok(invitationResponse)
  resend(@CurrentRecruiter() recruiter: RecruiterIdentity, @Param("id", ParseUUIDPipe) id: string) {
    return this.team.resend(recruiter, id);
  }
  @Header("Cache-Control", "private, no-store")
  @Delete("team/invitations/:id")
  @HttpCode(204)
  @ApiResponse({ status: 204 })
  revoke(@CurrentRecruiter() recruiter: RecruiterIdentity, @Param("id", ParseUUIDPipe) id: string) {
    return this.team.revoke(recruiter, id);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("team/invitations/:id/accept")
  @HttpCode(200)
  @ok(invitationResponse)
  accept(@CurrentRecruiter() recruiter: RecruiterIdentity, @Param("id", ParseUUIDPipe) id: string) {
    return this.team.respond(recruiter, id, true);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("team/invitations/:id/decline")
  @HttpCode(200)
  @ok(invitationResponse)
  decline(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.team.respond(recruiter, id, false);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("candidates/:videoCvId/share")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(teamShareSchema) })
  @ok(z.object({ shared: z.literal(true) }))
  share(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("videoCvId", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(teamShareSchema)) input: z.output<typeof teamShareSchema>,
  ) {
    return this.team.share(recruiter, id, input.note || null);
  }
  @Header("Cache-Control", "private, no-store")
  @Get("team/shares")
  @ok(pageSchema(shareSchema))
  shares(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(pageOnlyQuerySchema)) page: PageQuery,
  ) {
    return this.team.shares(recruiter, page);
  }
  @Header("Cache-Control", "private, no-store")
  @Delete("team/shares/:id")
  @HttpCode(204)
  @ApiResponse({ status: 204 })
  unshare(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.team.unshare(recruiter, id);
  }
}
