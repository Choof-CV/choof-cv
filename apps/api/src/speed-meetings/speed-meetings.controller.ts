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
import { ApiBody, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { CurrentSession } from "../auth/session.guard.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import { staffOf } from "../admin/admin.service.js";
import { PAGE_DEFAULT, PAGE_MAX, pageSchema } from "../candidate-jobs/pagination.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  alertsConsentSchema,
  cancelInputSchema,
  candidateListQuerySchema,
  candidateSpeedMeetingSchema,
  type CandidateSpeedMeetingView,
  recommendedSpeedMeetingSchema,
  type RecommendedSpeedMeetingView,
  decisionInputSchema,
  invitationsInputSchema,
  recruiterListQuerySchema,
  recruiterRegistrationSchema,
  type RecruiterRegistrationView,
  recruiterSpeedMeetingSchema,
  type RecruiterSpeedMeetingView,
  SPEED_MEETING_STATUSES,
  speedMeetingInputSchema,
  REGISTRATION_STATUSES,
  registrationsQuerySchema,
  adminSpeedMeetingSchema,
  type AdminSpeedMeetingView,
  removalInputSchema,
  liveSchema,
  type LiveView,
} from "./speed-meetings.schemas.js";
import { SpeedMeetingsService } from "./speed-meetings.service.js";

const NO_STORE = "private, no-store";
type Page<T> = { items: T[]; nextCursor: string | null };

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
const meeting = z.object({ speedMeeting: recruiterSpeedMeetingSchema });
const candidateMeeting = z.object({ speedMeeting: candidateSpeedMeetingSchema });
const registration = z.object({ registration: recruiterRegistrationSchema });
const invalid = problem(
  HttpStatus.BAD_REQUEST,
  "VALIDATION_FAILED : champ invalide, inconnu, référentiel inactif",
);
const missing = problem(HttpStatus.NOT_FOUND, "NOT_FOUND : événement ou inscription introuvable");
const transition = problem(
  HttpStatus.CONFLICT,
  "CONFLICT : statut incompatible (invalid_status, not_live, too_early, past, invalid_transition, interview_in_progress…)",
);
const restricted = problem(
  HttpStatus.FORBIDDEN,
  "FORBIDDEN : entreprise refusée ou restreinte (company.restricted) ; alerte réservée aux entreprises vérifiées",
);

/**
 * Speed Meetings de l'entreprise (`/v1/recruiter/speed-meetings`, CDC §9.4) : création, publication et alerte
 * urgente, invitations, ouverture de la salle d'attente, déroulement (présence, appel, fin, absence), décisions,
 * tableau de bord. L'entreprise est celle de la session.
 */
@ApiTags("recruiter")
@Controller("recruiter/speed-meetings")
@RecruiterOnly()
@problem(HttpStatus.CONFLICT, "CONFLICT : entreprise à créer d'abord (company.required)")
export class RecruiterSpeedMeetingsController {
  constructor(@Inject(SpeedMeetingsService) private readonly meetings: SpeedMeetingsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @apply([query("status", { type: "string", enum: [...SPEED_MEETING_STATUSES] }), ...pageParams])
  @ok(
    pageSchema(recruiterSpeedMeetingSchema),
    "Événements de l'entreprise, les plus récents d'abord",
  )
  @invalid
  async list(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(recruiterListQuerySchema))
    filters: z.output<typeof recruiterListQuerySchema>,
  ): Promise<Page<RecruiterSpeedMeetingView>> {
    return this.meetings.list(recruiter, filters);
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(speedMeetingInputSchema) })
  @ok(meeting, "Événement créé (brouillon)", HttpStatus.CREATED)
  @invalid
  @restricted
  async create(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(speedMeetingInputSchema))
    input: z.output<typeof speedMeetingInputSchema>,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.create(recruiter, input) };
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(meeting, "Événement et tableau de bord")
  @missing
  async get(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.get(recruiter, id) };
  }

  @Put(":id")
  @ApiBody({ schema: zodToOpenApi(speedMeetingInputSchema) })
  @ok(meeting, "Événement modifié")
  @invalid
  @missing
  @transition
  @restricted
  async update(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(speedMeetingInputSchema))
    input: z.output<typeof speedMeetingInputSchema>,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.update(recruiter, id, input) };
  }

  @Post(":id/publish")
  @HttpCode(HttpStatus.OK)
  @ok(meeting, "Publié ; événement urgent : alerte envoyée aux candidats éligibles ayant consenti")
  @missing
  @transition
  @restricted
  async publish(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.publish(recruiter, id) };
  }

  @Post(":id/alert")
  @HttpCode(HttpStatus.OK)
  @ok(meeting, "Alerte urgente relancée (nouveaux candidats éligibles seulement)")
  @missing
  @transition
  @restricted
  async alert(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.alert(recruiter, id) };
  }

  @Post(":id/invitations")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(invitationsInputSchema) })
  @ok(
    z.object({
      invited: z.int(),
      skipped: z.array(z.object({ videoCvId: z.uuid(), reason: z.string() })),
    }),
    "Invitations envoyées ; candidats ignorés (non visibles, déjà invités ou inscrits, refus)",
  )
  @invalid
  @missing
  @transition
  @restricted
  async invite(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(invitationsInputSchema))
    input: z.output<typeof invitationsInputSchema>,
  ): Promise<{ invited: number; skipped: { videoCvId: string; reason: string }[] }> {
    return this.meetings.invite(recruiter, id, input.videoCvIds);
  }

  @Post(":id/open")
  @HttpCode(HttpStatus.OK)
  @ok(meeting, "Événement ouvert : salle d'attente et entretiens")
  @missing
  @transition
  @restricted
  async open(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.open(recruiter, id) };
  }

  @Post(":id/close")
  @HttpCode(HttpStatus.OK)
  @ok(meeting, "Événement terminé : absences enregistrées")
  @missing
  @transition
  async close(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.close(recruiter, id) };
  }

  @Post(":id/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(cancelInputSchema) })
  @ok(meeting, "Événement annulé : inscrits notifiés")
  @invalid
  @missing
  @transition
  async cancel(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelInputSchema)) input: z.output<typeof cancelInputSchema>,
  ): Promise<{ speedMeeting: RecruiterSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.cancel(recruiter, id, input.reason) };
  }

  @Get(":id/registrations")
  @Header("Cache-Control", NO_STORE)
  @apply([query("status", { type: "string", enum: [...REGISTRATION_STATUSES] }), ...pageParams])
  @ok(
    pageSchema(recruiterRegistrationSchema),
    "Inscriptions paginées : ordre de passage, liste d'attente, invitations, autres",
  )
  @invalid
  @missing
  async registrations(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(registrationsQuerySchema))
    page: z.output<typeof registrationsQuerySchema>,
  ): Promise<Page<RecruiterRegistrationView>> {
    return this.meetings.registrations(recruiter, id, page);
  }

  @Post(":id/registrations/:registrationId/:action")
  @HttpCode(HttpStatus.OK)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Présence (check-in), appel (call), fin (finish), absence (no-show)",
  })
  @ok(registration, "Inscription mise à jour")
  @missing
  @transition
  @restricted
  async attendance(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("registrationId", ParseUUIDPipe) registrationId: string,
    @Param("action", new ZodValidationPipe(z.enum(["check-in", "call", "finish", "no-show"])))
    action: "check-in" | "call" | "finish" | "no-show",
  ): Promise<{ registration: RecruiterRegistrationView }> {
    return { registration: await this.meetings.attendance(recruiter, id, registrationId, action) };
  }

  @Get(":id/registrations/:registrationId/live")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ live: liveSchema }), "Visio intégrée de l'entretien en cours (jeton court, D-064)")
  @missing
  @transition
  async live(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("registrationId", ParseUUIDPipe) registrationId: string,
  ): Promise<{ live: LiveView }> {
    return { live: await this.meetings.recruiterLive(recruiter, id, registrationId) };
  }

  @Put(":id/registrations/:registrationId/decision")
  @ApiBody({ schema: zodToOpenApi(decisionInputSchema) })
  @ok(registration, "Décision enregistrée (candidat notifié, sauf « à revoir »)")
  @invalid
  @missing
  @transition
  async decide(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("registrationId", ParseUUIDPipe) registrationId: string,
    @Body(new ZodValidationPipe(decisionInputSchema)) input: z.output<typeof decisionInputSchema>,
  ): Promise<{ registration: RecruiterRegistrationView }> {
    return {
      registration: await this.meetings.decide(recruiter, id, registrationId, input.decision),
    };
  }
}

/**
 * Speed Meetings vus par le candidat (`/v1/candidate/speed-meetings`, CDC §9.4) : fil des événements, détail,
 * inscription en un clic, refus, désinscription, liste d'attente, salle d'attente ; consentement aux alertes.
 */
@ApiTags("candidate")
@Controller("candidate")
@CandidateOnly()
@problem(
  HttpStatus.CONFLICT,
  "CONFLICT : profil à créer d'abord (profile.required) ; statut incompatible",
)
export class CandidateSpeedMeetingsController {
  constructor(@Inject(SpeedMeetingsService) private readonly meetings: SpeedMeetingsService) {}

  @Get("speed-meeting-alerts")
  @Header("Cache-Control", NO_STORE)
  @ok(alertsConsentSchema, "Consentement aux alertes de recrutement urgent (désactivé par défaut)")
  async consent(@CurrentCandidate() candidate: CandidateIdentity): Promise<{ enabled: boolean }> {
    return this.meetings.alertsConsent(candidate);
  }

  @Put("speed-meeting-alerts")
  @ApiBody({ schema: zodToOpenApi(alertsConsentSchema) })
  @ok(alertsConsentSchema, "Consentement enregistré")
  @invalid
  async setConsent(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(alertsConsentSchema)) input: z.output<typeof alertsConsentSchema>,
  ): Promise<{ enabled: boolean }> {
    return this.meetings.setAlertsConsent(candidate, input.enabled);
  }

  /** Compteur du bouton « en direct » du fil : Speed Meetings en cours qui correspondent au candidat. */
  @Get("speed-meetings/live-count")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ live: z.int() }), "Speed Meetings en direct correspondant au profil du candidat")
  async liveCount(@CurrentCandidate() candidate: CandidateIdentity): Promise<{ live: number }> {
    return this.meetings.candidateLiveCount(candidate);
  }

  /** Speed Meetings recommandés : compatibilité avec le CV structuré du candidat, explication (§8). */
  @Get("speed-meetings/recommended")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ items: z.array(recommendedSpeedMeetingSchema) }),
    "Speed Meetings ouverts au candidat, du plus compatible au moins compatible (10 au plus)",
  )
  async recommended(
    @CurrentCandidate() candidate: CandidateIdentity,
  ): Promise<{ items: RecommendedSpeedMeetingView[] }> {
    return this.meetings.candidateRecommendations(candidate);
  }

  @Get("speed-meetings")
  @Header("Cache-Control", NO_STORE)
  @apply([
    query("companyId", { type: "string", format: "uuid" }, "Événements d'une entreprise"),
    query("mine", { type: "boolean" }, "Mes inscriptions et invitations"),
    ...pageParams,
  ])
  @ok(
    pageSchema(candidateSpeedMeetingSchema),
    "Événements à venir (les plus proches d'abord), ou mes inscriptions",
  )
  @invalid
  async list(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Query(new ZodValidationPipe(candidateListQuerySchema))
    filters: z.output<typeof candidateListQuerySchema>,
  ): Promise<Page<CandidateSpeedMeetingView>> {
    return this.meetings.candidateList(candidate, filters);
  }

  @Get("speed-meetings/:id")
  @Header("Cache-Control", NO_STORE)
  @ok(candidateMeeting, "Événement, mon inscription, salle d'attente")
  @missing
  async detail(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ speedMeeting: CandidateSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.candidateDetail(candidate, id) };
  }

  @Post("speed-meetings/:id/:action")
  @HttpCode(HttpStatus.OK)
  @ApiResponse({
    status: HttpStatus.OK,
    description:
      "register (un clic, confirmation d'invitation), decline, unregister, check-in (salle d'attente)",
  })
  @ok(candidateMeeting, "Inscription mise à jour")
  @missing
  @problem(
    HttpStatus.FORBIDDEN,
    "FORBIDDEN : événement réservé aux invités (speedMeeting.invitation_required)",
  )
  async act(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param(
      "action",
      new ZodValidationPipe(z.enum(["register", "decline", "unregister", "check-in"])),
    )
    action: "register" | "decline" | "unregister" | "check-in",
  ): Promise<{ speedMeeting: CandidateSpeedMeetingView }> {
    const run = {
      register: () => this.meetings.register(candidate, id),
      decline: () => this.meetings.decline(candidate, id),
      unregister: () => this.meetings.unregister(candidate, id),
      "check-in": () => this.meetings.checkIn(candidate, id),
    }[action];
    return { speedMeeting: await run() };
  }
}

/**
 * Modération des Speed Meetings (`/v1/admin/speed-meetings`, CDC §10, SM-10) : consultation (entreprise,
 * signalements en cours, journal) et retrait motivé, consigné dans le journal en ajout seulement.
 */
@ApiTags("admin")
@Controller("admin/speed-meetings")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminSpeedMeetingsController {
  constructor(@Inject(SpeedMeetingsService) private readonly meetings: SpeedMeetingsService) {}

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ speedMeeting: adminSpeedMeetingSchema }),
    "Événement, signalements en cours, journal",
  )
  @missing
  async get(
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ speedMeeting: AdminSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.adminGet(id) };
  }

  @Post(":id/remove")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(removalInputSchema) })
  @ok(
    z.object({ speedMeeting: adminSpeedMeetingSchema }),
    "Événement retiré : inscrits et entreprise notifiés",
  )
  @invalid
  @missing
  @transition
  async remove(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(removalInputSchema)) input: z.output<typeof removalInputSchema>,
  ): Promise<{ speedMeeting: AdminSpeedMeetingView }> {
    return { speedMeeting: await this.meetings.remove(staffOf(session), id, input.reason) };
  }
}
