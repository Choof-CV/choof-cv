import {
  Body,
  Controller,
  Get,
  Header,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from "@nestjs/common";
import { ApiBody, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { CurrentSession } from "../auth/session.guard.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import { PAGE_DEFAULT, PAGE_MAX, pageSchema } from "../candidate-jobs/pagination.js";
import { WORK_TYPES } from "../candidate-profile/candidate-profile.schemas.js";
import { LANGUAGE_LEVELS } from "../candidate-profile/candidate-sections.schemas.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  auditScoreSchema,
  type AuditScoreView,
  bestCandidatesPageSchema,
  type BestCandidatesPage,
  matchSchema,
  type MatchView,
  recommendationSchema,
  type RecommendationView,
  recommendationsQuerySchema,
  relevanceQuerySchema,
  relevantCandidateSchema,
  type RelevantCandidateView,
  scoresQuerySchema,
  talentDigestSchema,
  type TalentDigestSettings,
  weightsInputSchema,
  weightsSchema,
  type WeightsView,
} from "./matching.schemas.js";
import { MatchingService } from "./matching.service.js";
import { TalentDigests } from "./talent-digest.service.js";

/** Réponses propres au compte : jamais de cache partagé ni conservé. */
const NO_STORE = "private, no-store";
type Page<T> = { items: T[]; nextCursor: string | null };

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string) =>
  ApiResponse({ status: HttpStatus.OK, description, schema: zodToOpenApi(schema) });
const query = (name: string, schema: Record<string, unknown>, description?: string) =>
  ApiQuery({ name, required: false, schema, description });
const uuid = { type: "string", format: "uuid" };
const apply =
  (decorators: MethodDecorator[]) =>
  (target: object, key: string | symbol, descriptor: PropertyDescriptor) => {
    for (const decorator of decorators) decorator(target, key, descriptor);
  };
const pageParams = [
  query("cursor", { type: "string" }, "Curseur opaque `nextCursor` de la page précédente"),
  query("limit", { type: "integer", minimum: 1, maximum: PAGE_MAX, default: PAGE_DEFAULT }),
];
/** Filtres du fil de découverte, communs aux classements par pertinence. */
const discoveryFilterParams = [
  query("q", { type: "string", minLength: 2, maxLength: 64 }, "Mot-clé (filtres du fil)"),
  query("occupationId", uuid),
  query("skillIds", { type: "string" }, "Compétences exigées, séparées par des virgules"),
  query("cityId", uuid),
  query("regionId", uuid),
  query("minExperienceYears", { type: "integer", minimum: 0, maximum: 50 }),
  query("maxExperienceYears", { type: "integer", minimum: 0, maximum: 50 }),
  query("immediateOnly", { type: "boolean" }),
  query("availableBy", { type: "string", format: "date" }),
  query("workType", { type: "string", enum: [...WORK_TYPES] }),
  query("languageId", uuid),
  query("languageMinLevel", { type: "string", enum: [...LANGUAGE_LEVELS] }),
  query("educationLevelId", uuid),
];
const invalidQuery = problem(
  HttpStatus.BAD_REQUEST,
  "VALIDATION_FAILED : paramètre invalide ou inconnu, curseur illisible (invalid_cursor)",
);

/**
 * Recommandations d'offres du candidat (CDC §8) : offres disponibles classées par score explicable, avec les
 * composantes et les raisons principales. Le candidat est celui de la session ; aucun identifiant n'est accepté.
 */
@ApiTags("candidate")
@Controller("candidate")
@CandidateOnly()
@problem(HttpStatus.CONFLICT, "CONFLICT : profil candidat à créer d'abord (profile.required)")
export class CandidateMatchingController {
  constructor(@Inject(MatchingService) private readonly matching: MatchingService) {}

  @Get("recommendations")
  @Header("Cache-Control", NO_STORE)
  @apply([
    query(
      "minScore",
      { type: "integer", minimum: 0, maximum: 100, default: 1 },
      "Score minimal (0 : toutes les offres disponibles)",
    ),
    ...pageParams,
  ])
  @ok(pageSchema(recommendationSchema), "Offres recommandées, score décroissant")
  @invalidQuery
  async recommendations(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Query(new ZodValidationPipe(recommendationsQuerySchema))
    page: z.output<typeof recommendationsQuerySchema>,
  ): Promise<Page<RecommendationView>> {
    return this.matching.recommendations(candidate, page);
  }

  @Get("jobs/:jobId/match")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ match: matchSchema }), "Score de correspondance et explication pour cette offre")
  @problem(
    HttpStatus.NOT_FOUND,
    "NOT_FOUND : offre inexistante, non disponible, d'une entreprise restreinte ou bloquée",
  )
  async jobMatch(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ match: MatchView }> {
    return { match: await this.matching.jobMatch(candidate, jobId) };
  }
}

/**
 * Tri par pertinence de l'entreprise (CDC §8) pour une de ses offres : tous les candidats visibles du fil restent
 * listés, du score le plus élevé au plus faible, avec l'explication. Entreprise : celle de la session.
 */
@ApiTags("recruiter")
@Controller("recruiter")
@RecruiterOnly()
@problem(HttpStatus.CONFLICT, "CONFLICT : entreprise à créer d'abord (company.required)")
export class RecruiterMatchingController {
  constructor(
    @Inject(MatchingService) private readonly matching: MatchingService,
    @Inject(TalentDigests) private readonly digests: TalentDigests,
  ) {}

  @Get("talent-digest")
  @Header("Cache-Control", NO_STORE)
  @ok(
    talentDigestSchema,
    "Fréquence de la notification « Nouveaux talents pour vous » (chaque semaine par défaut)",
  )
  async talentDigest(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
  ): Promise<TalentDigestSettings> {
    return this.digests.settings(recruiter);
  }

  @Put("talent-digest")
  @ApiBody({ schema: zodToOpenApi(talentDigestSchema) })
  @ok(talentDigestSchema, "Fréquence enregistrée (WEEKLY, DAILY ou OFF)")
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED : fréquence inconnue, champ inconnu")
  async setTalentDigest(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(talentDigestSchema)) input: z.output<typeof talentDigestSchema>,
  ): Promise<TalentDigestSettings> {
    return this.digests.setSettings(recruiter, input);
  }

  @Get("matching/candidates")
  @Header("Cache-Control", NO_STORE)
  @apply([...discoveryFilterParams, ...pageParams])
  @ok(
    bestCandidatesPageSchema,
    "Candidats visibles classés par meilleure correspondance avec les offres ouvertes de l'entreprise, avec l'offre proposée et l'explication (aucun profil visible masqué)",
  )
  @invalidQuery
  @problem(
    HttpStatus.FORBIDDEN,
    "FORBIDDEN : entreprise refusée ou restreinte par l'administration (company.restricted)",
  )
  async bestCandidates(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(relevanceQuerySchema))
    filters: z.output<typeof relevanceQuerySchema>,
  ): Promise<BestCandidatesPage> {
    return this.matching.bestCandidates(recruiter, filters);
  }

  @Get("jobs/:jobId/candidates")
  @Header("Cache-Control", NO_STORE)
  @apply([...discoveryFilterParams, ...pageParams])
  @ok(
    pageSchema(relevantCandidateSchema),
    "Candidats visibles classés par pertinence pour l'offre (aucun profil visible masqué)",
  )
  @invalidQuery
  @problem(
    HttpStatus.FORBIDDEN,
    "FORBIDDEN : entreprise refusée ou restreinte par l'administration (company.restricted)",
  )
  @problem(
    HttpStatus.NOT_FOUND,
    "NOT_FOUND : offre inexistante, archivée ou d'une autre entreprise",
  )
  async relevantCandidates(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
    @Query(new ZodValidationPipe(relevanceQuerySchema))
    filters: z.output<typeof relevanceQuerySchema>,
  ): Promise<Page<RelevantCandidateView>> {
    return this.matching.relevantCandidates(recruiter, jobId, filters);
  }

  @Get("applications/:id/match")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ match: matchSchema }), "Score du candidat pour l'offre de sa candidature")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : candidature inconnue ou d'une autre entreprise")
  async applicationMatch(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) applicationId: string,
  ): Promise<{ match: MatchView }> {
    return { match: await this.matching.applicationMatch(recruiter, applicationId) };
  }
}

/** Pondérations du matching et audit des scores (CDC §8, §10 « Paramètres ») : administrateurs seulement. */
@ApiTags("admin")
@Controller("admin/matching")
@StaffOnly("ADMIN")
export class AdminMatchingController {
  constructor(@Inject(MatchingService) private readonly matching: MatchingService) {}

  @Get("weights")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ current: weightsSchema, history: z.array(weightsSchema) }),
    "Pondérations actuelles et historique (50 dernières versions)",
  )
  async weights(): Promise<{ current: WeightsView; history: WeightsView[] }> {
    return this.matching.weights();
  }

  @Put("weights")
  @ApiBody({ schema: zodToOpenApi(weightsInputSchema) })
  @ok(
    z.object({ weights: weightsSchema }),
    "Nouvelle version des pondérations, appliquée aux calculs suivants",
  )
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED : valeur hors 0–100, motif absent, champ inconnu",
  )
  @problem(
    HttpStatus.UNPROCESSABLE_ENTITY,
    "UNPROCESSABLE_CONTENT : somme des pondérations différente de 100 (weights.sum_must_be_100)",
  )
  async setWeights(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(weightsInputSchema)) input: z.output<typeof weightsInputSchema>,
  ): Promise<{ weights: WeightsView }> {
    return { weights: await this.matching.setWeights(session.user.id, input) };
  }

  @Get("scores")
  @Header("Cache-Control", NO_STORE)
  @apply([
    query("jobOfferId", uuid, "Scores conservés de cette offre"),
    query("candidateUserId", uuid, "Scores conservés de ce candidat"),
    ...pageParams,
  ])
  @ok(
    pageSchema(auditScoreSchema),
    "Scores conservés (composantes, raisons, versions), score décroissant",
  )
  @invalidQuery
  async scores(
    @Query(new ZodValidationPipe(scoresQuerySchema)) filters: z.output<typeof scoresQuerySchema>,
  ): Promise<Page<AuditScoreView>> {
    return this.matching.auditScores(filters);
  }
}
