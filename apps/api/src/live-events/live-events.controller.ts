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
import { staffOf } from "../admin/admin.service.js";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { CurrentSession } from "../auth/session.guard.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import { removalInputSchema } from "../speed-meetings/speed-meetings.schemas.js";
import type { LiveView } from "../speed-meetings/speed-meetings.schemas.js";
import type { LiveViewer } from "./live-events.repository.js";
import {
  adminLiveEventSchema,
  type AdminLiveEventView,
  liveEventInputSchema,
  liveEventSchema,
  liveEventsQuerySchema,
  type LiveEventView,
  liveMessageInputSchema,
  liveMessageSchema,
  liveMessagesQuerySchema,
  type LiveMessageView,
  liveSchema,
} from "./live-events.schemas.js";
import { LiveEventsService, type LiveTransition } from "./live-events.service.js";

const NO_STORE = "private, no-store";
const ok = (schema: z.ZodType, description: string, status: number = HttpStatus.OK) =>
  ApiResponse({ status, description, schema: zodToOpenApi(schema) });
const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const one = z.object({ liveEvent: liveEventSchema });
const many = z.object({ items: z.array(liveEventSchema) });
const chat = z.object({ items: z.array(liveMessageSchema) });
const transitionPipe = new ZodValidationPipe(z.enum(["start", "end", "cancel"]));

/** Routes communes à l'hôte et au public d'un direct, pour un lecteur donné. */
abstract class LiveEventRoutes {
  constructor(protected readonly service: LiveEventsService) {}

  protected async detail(viewer: LiveViewer, id: string): Promise<{ liveEvent: LiveEventView }> {
    return { liveEvent: await this.service.get(viewer, id) };
  }
  protected async act(
    viewer: LiveViewer,
    id: string,
    action: LiveTransition,
  ): Promise<{ liveEvent: LiveEventView }> {
    return { liveEvent: await this.service.transition(viewer, id, action) };
  }
  protected async joinRoom(viewer: LiveViewer, id: string): Promise<{ live: LiveView }> {
    return { live: await this.service.room(viewer, id) };
  }
  protected async listMessages(
    viewer: LiveViewer,
    id: string,
    after?: string,
  ): Promise<{ items: LiveMessageView[] }> {
    return { items: await this.service.messages(viewer, id, after) };
  }
  protected async postMessage(
    viewer: LiveViewer,
    id: string,
    body: string,
  ): Promise<{ items: LiveMessageView[] }> {
    return { items: await this.service.post(viewer, id, body) };
  }
}

/** Directs vus par le candidat (§9.3) : événements emploi des entreprises vérifiées, et ses pitchs. */
@ApiTags("candidate")
@Controller("candidate")
@CandidateOnly()
export class CandidateLiveEventsController extends LiveEventRoutes {
  constructor(@Inject(LiveEventsService) service: LiveEventsService) {
    super(service);
  }

  @Get("live-events")
  @Header("Cache-Control", NO_STORE)
  @ok(many, "Événements emploi en direct ou à venir (entreprises vérifiées)")
  async feed(
    @CurrentCandidate() candidate: CandidateIdentity,
  ): Promise<{ items: LiveEventView[] }> {
    return { items: await this.service.feed(this.service.candidateViewer(candidate)) };
  }

  @Get("live-pitches")
  @Header("Cache-Control", NO_STORE)
  @ok(many, "Mes pitchs")
  async mine(
    @CurrentCandidate() candidate: CandidateIdentity,
  ): Promise<{ items: LiveEventView[] }> {
    return { items: await this.service.mine(this.service.candidateViewer(candidate)) };
  }

  @Post("live-pitches")
  @ApiBody({ schema: zodToOpenApi(liveEventInputSchema) })
  @ok(one, "Pitch programmé (visible des entreprises vérifiées seulement)", HttpStatus.CREATED)
  @problem(HttpStatus.CONFLICT, "CONFLICT : profil candidat requis")
  async create(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(liveEventInputSchema)) input: z.output<typeof liveEventInputSchema>,
  ): Promise<{ liveEvent: LiveEventView }> {
    return { liveEvent: await this.service.createPitch(candidate, input) };
  }

  @Get("live/:id")
  @Header("Cache-Control", NO_STORE)
  @ok(one, "Direct")
  async get(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.detail(this.service.candidateViewer(candidate), id);
  }

  @Get("live/:id/room")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ live: liveSchema }), "Salle du direct en cours (jeton court)")
  async room(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.joinRoom(this.service.candidateViewer(candidate), id);
  }

  @Get("live/:id/messages")
  @Header("Cache-Control", NO_STORE)
  @ok(chat, "Questions du chat")
  async messages(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(liveMessagesQuerySchema))
    query: z.output<typeof liveMessagesQuerySchema>,
  ) {
    return this.listMessages(this.service.candidateViewer(candidate), id, query.after);
  }

  @Post("live/:id/messages")
  @ApiBody({ schema: zodToOpenApi(liveMessageInputSchema) })
  @ok(chat, "Question envoyée", HttpStatus.CREATED)
  @problem(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_REQUESTS : une question toutes les 3 secondes")
  async post(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(liveMessageInputSchema))
    input: z.output<typeof liveMessageInputSchema>,
  ) {
    return this.postMessage(this.service.candidateViewer(candidate), id, input.body);
  }

  @Post("live/:id/messages/:messageId/:action")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: "Message masqué ou auteur exclu (présentateur)",
  })
  async moderate(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
    @Param("action", new ZodValidationPipe(z.enum(["hide", "ban"]))) action: "hide" | "ban",
  ): Promise<void> {
    const viewer = this.service.candidateViewer(candidate);
    await (action === "hide"
      ? this.service.hide(viewer, id, messageId)
      : this.service.ban(viewer, id, messageId));
  }

  // Déclarée après « messages » : `live/:id/messages` ne doit jamais être lue comme une action.
  @Post("live/:id/:action")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Démarrer, terminer ou annuler (présentateur)")
  async transition(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("action", transitionPipe) action: LiveTransition,
  ) {
    return this.act(this.service.candidateViewer(candidate), id, action);
  }
}

/** Directs vus par l'entreprise (§9.3) : ses événements emploi, et les pitchs des candidats (si vérifiée). */
@ApiTags("recruiter")
@Controller("recruiter")
@RecruiterOnly()
export class RecruiterLiveEventsController extends LiveEventRoutes {
  constructor(@Inject(LiveEventsService) service: LiveEventsService) {
    super(service);
  }

  @Get("live-pitches")
  @Header("Cache-Control", NO_STORE)
  @ok(many, "Pitchs de candidats en direct ou à venir (entreprises vérifiées seulement)")
  @problem(HttpStatus.FORBIDDEN, "FORBIDDEN : entreprise non vérifiée")
  async feed(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
  ): Promise<{ items: LiveEventView[] }> {
    return { items: await this.service.feed(await this.service.recruiterViewer(recruiter)) };
  }

  @Get("live-events")
  @Header("Cache-Control", NO_STORE)
  @ok(many, "Événements emploi de l'entreprise")
  async mine(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
  ): Promise<{ items: LiveEventView[] }> {
    return { items: await this.service.mine(await this.service.recruiterViewer(recruiter)) };
  }

  @Post("live-events")
  @ApiBody({ schema: zodToOpenApi(liveEventInputSchema) })
  @ok(one, "Événement emploi programmé", HttpStatus.CREATED)
  @problem(HttpStatus.FORBIDDEN, "FORBIDDEN : entreprise non vérifiée ou restreinte")
  async create(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(liveEventInputSchema)) input: z.output<typeof liveEventInputSchema>,
  ): Promise<{ liveEvent: LiveEventView }> {
    return { liveEvent: await this.service.createEvent(recruiter, input) };
  }

  @Get("live/:id")
  @Header("Cache-Control", NO_STORE)
  @ok(one, "Direct")
  async get(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.detail(await this.service.recruiterViewer(recruiter), id);
  }

  @Get("live/:id/room")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ live: liveSchema }), "Salle du direct en cours (jeton court)")
  async room(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.joinRoom(await this.service.recruiterViewer(recruiter), id);
  }

  @Get("live/:id/messages")
  @Header("Cache-Control", NO_STORE)
  @ok(chat, "Questions du chat")
  async messages(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(liveMessagesQuerySchema))
    query: z.output<typeof liveMessagesQuerySchema>,
  ) {
    return this.listMessages(await this.service.recruiterViewer(recruiter), id, query.after);
  }

  @Post("live/:id/messages")
  @ApiBody({ schema: zodToOpenApi(liveMessageInputSchema) })
  @ok(chat, "Question envoyée", HttpStatus.CREATED)
  @problem(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_REQUESTS : une question toutes les 3 secondes")
  async post(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(liveMessageInputSchema))
    input: z.output<typeof liveMessageInputSchema>,
  ) {
    return this.postMessage(await this.service.recruiterViewer(recruiter), id, input.body);
  }

  @Post("live/:id/messages/:messageId/:action")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: "Message masqué ou auteur exclu (présentateur)",
  })
  async moderate(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
    @Param("action", new ZodValidationPipe(z.enum(["hide", "ban"]))) action: "hide" | "ban",
  ): Promise<void> {
    const viewer = await this.service.recruiterViewer(recruiter);
    await (action === "hide"
      ? this.service.hide(viewer, id, messageId)
      : this.service.ban(viewer, id, messageId));
  }

  // Déclarée après « messages » : `live/:id/messages` ne doit jamais être lue comme une action.
  @Post("live/:id/:action")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Démarrer, terminer ou annuler (présentateur)")
  async transition(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("action", transitionPipe) action: LiveTransition,
  ) {
    return this.act(await this.service.recruiterViewer(recruiter), id, action);
  }
}

/** Modération des directs (§10) : liste, signalements ouverts, retrait motivé journalisé. */
@ApiTags("admin")
@Controller("admin/live-events")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminLiveEventsController {
  constructor(@Inject(LiveEventsService) private readonly service: LiveEventsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ items: z.array(adminLiveEventSchema), nextCursor: z.null() }),
    "Directs (200 derniers)",
  )
  async list(
    @Query(new ZodValidationPipe(liveEventsQuerySchema))
    query: z.output<typeof liveEventsQuerySchema>,
  ): Promise<{ items: AdminLiveEventView[]; nextCursor: null }> {
    return { items: await this.service.adminList(query.status), nextCursor: null };
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ liveEvent: adminLiveEventSchema }),
    "Direct : signalements ouverts, nombre de messages",
  )
  async get(@Param("id", ParseUUIDPipe) id: string): Promise<{ liveEvent: AdminLiveEventView }> {
    return { liveEvent: await this.service.adminGet(id) };
  }

  @Post(":id/remove")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(removalInputSchema) })
  @ok(z.object({ liveEvent: adminLiveEventSchema }), "Direct retiré, décision journalisée")
  async remove(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(removalInputSchema)) input: z.output<typeof removalInputSchema>,
  ): Promise<{ liveEvent: AdminLiveEventView }> {
    return { liveEvent: await this.service.remove(staffOf(session), id, input.reason) };
  }
}
