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
import { ApiBody, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { PAGE_DEFAULT, PAGE_MAX, pageSchema } from "../candidate-jobs/pagination.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  answerInputSchema,
  applyInvitationInputSchema,
  candidateInvitationSchema,
  type CandidateInvitationView,
  candidateInvitationsQuerySchema,
  infoRequestInputSchema,
  interviewInvitationInputSchema,
  INVITATION_KINDS,
  INVITATION_STATUSES,
  recruiterInvitationSchema,
  type RecruiterInvitationView,
  recruiterInvitationsQuerySchema,
} from "./invitations.schemas.js";
import { InvitationsService } from "./invitations.service.js";
import { liveSchema, type LiveView } from "../speed-meetings/speed-meetings.schemas.js";

const liveOne = z.object({ live: liveSchema });

/** Réponses propres à un compte : jamais de cache partagé ni conservé. */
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
const apply =
  (decorators: MethodDecorator[]) =>
  (target: object, key: string | symbol, descriptor: PropertyDescriptor) => {
    for (const decorator of decorators) decorator(target, key, descriptor);
  };
const pageParams = [
  query("cursor", { type: "string" }, "Curseur opaque `nextCursor` de la page précédente"),
  query("limit", { type: "integer", minimum: 1, maximum: PAGE_MAX, default: PAGE_DEFAULT }),
];
const statusQuery = query("status", { type: "string", enum: [...INVITATION_STATUSES] });
const invalidQuery = problem(
  HttpStatus.BAD_REQUEST,
  "VALIDATION_FAILED : paramètre invalide ou inconnu, curseur illisible (invalid_cursor)",
);
const invalidBody = (detail: string) =>
  problem(HttpStatus.BAD_REQUEST, `VALIDATION_FAILED : champ invalide ou inconnu${detail}`);
const tooMany = problem(
  HttpStatus.TOO_MANY_REQUESTS,
  "TOO_MANY_REQUESTS : limite quotidienne d'invitations du recruteur atteinte (daily_invitation_limit, extension retryAfterSeconds)",
);
const recruiterOne = z.object({ invitation: recruiterInvitationSchema });
const candidateOne = z.object({ invitation: candidateInvitationSchema });
type RecruiterOne = { invitation: RecruiterInvitationView };
type CandidateOne = { invitation: CandidateInvitationView };

/**
 * Invitations envoyées par l'entreprise du recruteur connecté (Lot 3.I, CDC §7.2, §7.4) : inviter à postuler
 * (candidat du fil, désigné par son CV vidéo publié), inviter à un entretien ou demander une information (candidature
 * reçue), suivi et annulation. L'entreprise est TOUJOURS celle de la session ; jamais de coordonnées.
 */
@ApiTags("recruiter")
@Controller("recruiter")
@RecruiterOnly()
@problem(HttpStatus.CONFLICT, "CONFLICT : entreprise à créer d'abord (company.required)")
export class RecruiterInvitationsController {
  constructor(@Inject(InvitationsService) private readonly service: InvitationsService) {}

  @Post("invitations")
  @ApiBody({ schema: zodToOpenApi(applyInvitationInputSchema) })
  @ok(recruiterOne, "Invitation à postuler envoyée (PENDING)", HttpStatus.CREATED)
  @invalidBody(
    " ; candidat absent, CV vidéo non publié ou profil non visible par l'entreprise (videoCvId.not_found) ; offre introuvable ou d'une autre entreprise (jobOfferId.not_found)",
  )
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : entreprise à créer d'abord (company.required), offre non ouverte (job_unavailable), candidature existante (already_applied), invitation déjà en cours (already_invited)",
  )
  @tooMany
  async inviteToApply(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(applyInvitationInputSchema))
    body: z.output<typeof applyInvitationInputSchema>,
  ): Promise<RecruiterOne> {
    return { invitation: await this.service.inviteToApply(recruiter, body) };
  }

  @Post("applications/:applicationId/interview-invitations")
  @ApiBody({ schema: zodToOpenApi(interviewInvitationInputSchema) })
  @ok(recruiterOne, "Invitation à un entretien envoyée (PENDING)", HttpStatus.CREATED)
  @invalidBody(
    " ; lieu requis en présentiel (details) ; date passée (scheduledAt.past) ou trop lointaine (scheduledAt.too_far)",
  )
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : candidature absente ou d'une autre entreprise")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : entreprise à créer d'abord (company.required), candidature retenue, refusée ou retirée (application_closed), invitation déjà en attente (already_invited)",
  )
  @tooMany
  async inviteToInterview(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("applicationId", ParseUUIDPipe) applicationId: string,
    @Body(new ZodValidationPipe(interviewInvitationInputSchema))
    body: z.output<typeof interviewInvitationInputSchema>,
  ): Promise<RecruiterOne> {
    return { invitation: await this.service.inviteToInterview(recruiter, applicationId, body) };
  }

  @Post("applications/:applicationId/info-requests")
  @ApiBody({ schema: zodToOpenApi(infoRequestInputSchema) })
  @ok(recruiterOne, "Demande d'information envoyée (PENDING)", HttpStatus.CREATED)
  @invalidBody("")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : candidature absente ou d'une autre entreprise")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : entreprise à créer d'abord (company.required), candidature retenue, refusée ou retirée (application_closed), demande déjà en attente (already_invited)",
  )
  @tooMany
  async requestInfo(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("applicationId", ParseUUIDPipe) applicationId: string,
    @Body(new ZodValidationPipe(infoRequestInputSchema))
    body: z.output<typeof infoRequestInputSchema>,
  ): Promise<RecruiterOne> {
    return { invitation: await this.service.requestInfo(recruiter, applicationId, body) };
  }

  @Get("invitations")
  @Header("Cache-Control", NO_STORE)
  @apply([
    query("kind", { type: "string", enum: [...INVITATION_KINDS] }),
    statusQuery,
    query(
      "applicationId",
      { type: "string", format: "uuid" },
      "Invitations liées à cette candidature reçue",
    ),
    ...pageParams,
  ])
  @ok(
    pageSchema(recruiterInvitationSchema),
    "Invitations de l'entreprise, les plus récentes d'abord",
  )
  @invalidQuery
  async list(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(recruiterInvitationsQuerySchema))
    filters: z.output<typeof recruiterInvitationsQuerySchema>,
  ): Promise<{ items: RecruiterInvitationView[]; nextCursor: string | null }> {
    return this.service.listForCompany(recruiter, filters);
  }

  @Get("invitations/:id")
  @Header("Cache-Control", NO_STORE)
  @ok(recruiterOne, "Invitation de l'entreprise")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'une autre entreprise")
  async get(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<RecruiterOne> {
    return { invitation: await this.service.getForCompany(recruiter, id) };
  }

  /** Entretien vidéo privé (§9.3, D-064) : salle et jeton court, autour de l'heure prévue. */
  @Get("invitations/:id/live")
  @Header("Cache-Control", NO_STORE)
  @ok(
    liveOne,
    "Visio intégrée de l'entretien (invitation vidéo acceptée, 15 min avant à 2 h après)",
  )
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'une autre entreprise")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : pas un entretien vidéo, non acceptée ou hors de l'horaire",
  )
  async live(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ live: LiveView }> {
    return { live: await this.service.liveForCompany(recruiter, id) };
  }

  /** Annulation d'une invitation en attente ; idempotente si déjà annulée. */
  @Post("invitations/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @ok(recruiterOne, "Invitation annulée (CANCELLED)")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'une autre entreprise")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : entreprise à créer d'abord (company.required), invitation plus en attente (not_pending)",
  )
  async cancel(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<RecruiterOne> {
    return { invitation: await this.service.cancel(recruiter, id) };
  }
}

/**
 * Invitations reçues par le candidat connecté (`/v1/candidate/invitations`, Lot 3.I) : consultation, accepter ou
 * refuser (postuler, entretien), répondre une fois (demande d'information). Postuler après une invitation : parcours
 * de candidature du Lot 3.F (`POST /v1/candidate/applications`), qui rattache l'invitation.
 */
@ApiTags("candidate")
@Controller("candidate/invitations")
@CandidateOnly()
export class CandidateInvitationsController {
  constructor(@Inject(InvitationsService) private readonly service: InvitationsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @apply([statusQuery, ...pageParams])
  @ok(pageSchema(candidateInvitationSchema), "Invitations du candidat, les plus récentes d'abord")
  @invalidQuery
  async list(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Query(new ZodValidationPipe(candidateInvitationsQuerySchema))
    filters: z.output<typeof candidateInvitationsQuerySchema>,
  ): Promise<{ items: CandidateInvitationView[]; nextCursor: string | null }> {
    return this.service.listForCandidate(candidate, filters);
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(candidateOne, "Invitation du candidat")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'un autre candidat")
  async get(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<CandidateOne> {
    return { invitation: await this.service.getForCandidate(candidate, id) };
  }

  /** Entretien vidéo privé (§9.3, D-064) : salle et jeton court, autour de l'heure prévue. */
  @Get(":id/live")
  @Header("Cache-Control", NO_STORE)
  @ok(
    liveOne,
    "Visio intégrée de l'entretien (invitation vidéo acceptée, 15 min avant à 2 h après)",
  )
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'un autre candidat")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : pas un entretien vidéo, non acceptée ou hors de l'horaire",
  )
  async live(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ live: LiveView }> {
    return { live: await this.service.liveForCandidate(candidate, id) };
  }

  /** Accepter (postuler, entretien) ; idempotent si déjà acceptée. */
  @Post(":id/accept")
  @HttpCode(HttpStatus.OK)
  @ok(candidateOne, "Invitation acceptée (ACCEPTED)")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'un autre candidat")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : demande d'information (kind.not_applicable), invitation plus en attente (not_pending)",
  )
  async accept(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<CandidateOne> {
    return { invitation: await this.service.accept(candidate, id) };
  }

  /** Refuser (postuler, entretien) ; idempotent si déjà refusée. */
  @Post(":id/decline")
  @HttpCode(HttpStatus.OK)
  @ok(candidateOne, "Invitation refusée (DECLINED)")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'un autre candidat")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : demande d'information (kind.not_applicable), invitation plus en attente (not_pending)",
  )
  async decline(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<CandidateOne> {
    return { invitation: await this.service.decline(candidate, id) };
  }

  /** Réponse unique à une demande d'information (statut ACCEPTED : « répondue »). */
  @Post(":id/answer")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(answerInputSchema) })
  @ok(candidateOne, "Réponse envoyée")
  @invalidBody("")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : invitation absente ou d'un autre candidat")
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : pas une demande d'information (kind.not_applicable), déjà répondue (already_answered), plus en attente (not_pending)",
  )
  async answer(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(answerInputSchema)) body: z.output<typeof answerInputSchema>,
  ): Promise<CandidateOne> {
    return { invitation: await this.service.answer(candidate, id, body.answer) };
  }
}
