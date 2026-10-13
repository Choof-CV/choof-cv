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
  Query,
} from "@nestjs/common";
import { ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import {
  acceptInvitationInputSchema,
  receivedInvitationSchema,
  type ReceivedInvitationView,
  sharesQuerySchema,
  teamInvitationInputSchema,
  teamSchema,
  teamShareInputSchema,
  teamShareSchema,
  type TeamShareView,
  type TeamView,
} from "./team.schemas.js";
import { TeamService } from "./team.service.js";

const NO_STORE = "private, no-store";
const ok = (schema: z.ZodType, description: string, status: number = HttpStatus.OK) =>
  ApiResponse({ status, description, schema: zodToOpenApi(schema) });
const one = z.object({ team: teamSchema });
const shares = z.object({ items: z.array(teamShareSchema) });

/** Équipe de l'entreprise et partage de profils (CDC §7.2 « partager dans l'équipe »). */
@ApiTags("recruiter")
@Controller("recruiter/team")
@RecruiterOnly()
export class TeamController {
  constructor(@Inject(TeamService) private readonly service: TeamService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(one, "Membres de l'entreprise ; invitations en attente (représentant)")
  async get(@CurrentRecruiter() recruiter: RecruiterIdentity): Promise<{ team: TeamView }> {
    return { team: await this.service.get(recruiter) };
  }

  @Post("invitations")
  @ApiBody({ schema: zodToOpenApi(teamInvitationInputSchema) })
  @ok(one, "Collègue invité par son adresse e-mail (représentant)", HttpStatus.CREATED)
  async invite(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(teamInvitationInputSchema))
    input: z.output<typeof teamInvitationInputSchema>,
  ): Promise<{ team: TeamView }> {
    return { team: await this.service.invite(recruiter, input.email) };
  }

  @Get("invitations/received")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ items: z.array(receivedInvitationSchema) }),
    "Invitations reçues (adresse du compte)",
  )
  async received(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
  ): Promise<{ items: ReceivedInvitationView[] }> {
    return { items: await this.service.received(recruiter) };
  }

  @Post("invitations/:id/accept")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBody({ schema: zodToOpenApi(acceptInvitationInputSchema) })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Entreprise rejointe" })
  async accept(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(acceptInvitationInputSchema))
    input: z.output<typeof acceptInvitationInputSchema>,
  ): Promise<void> {
    await this.service.accept(recruiter, id, input);
  }

  @Post("invitations/:id/decline")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Invitation refusée" })
  async decline(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.service.decline(recruiter, id);
  }

  @Post("invitations/:id/revoke")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Invitation retirée (représentant)")
  async revoke(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ team: TeamView }> {
    return { team: await this.service.revoke(recruiter, id) };
  }

  @Post("members/:userId/remove")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Collègue retiré de l'entreprise (représentant)")
  async remove(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("userId", ParseUUIDPipe) userId: string,
  ): Promise<{ team: TeamView }> {
    return { team: await this.service.removeMember(recruiter, userId) };
  }

  @Get("shares")
  @Header("Cache-Control", NO_STORE)
  @ok(shares, "Profils partagés reçus ou envoyés (profils encore visibles de l'entreprise)")
  async list(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(sharesQuerySchema)) query: z.output<typeof sharesQuerySchema>,
  ): Promise<{ items: TeamShareView[] }> {
    return { items: await this.service.shares(recruiter, query.box) };
  }

  @Post("shares")
  @ApiBody({ schema: zodToOpenApi(teamShareInputSchema) })
  @ok(shares, "Profil partagé avec un collègue", HttpStatus.CREATED)
  async share(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(teamShareInputSchema)) input: z.output<typeof teamShareInputSchema>,
  ): Promise<{ items: TeamShareView[] }> {
    return { items: await this.service.share(recruiter, input) };
  }

  @Post("shares/:id/read")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Partage lu" })
  async read(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.service.markRead(recruiter, id);
  }
}
