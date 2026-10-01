import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import { ApiBody, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  applicationDetailSchema,
  type ApplicationDetailView,
  applicationInputSchema,
  applicationSchema,
  type ApplicationView,
  favoriteSchema,
  type FavoriteView,
  jobDetailSchema,
  type JobDetail,
  jobSearchQuerySchema,
  jobSummarySchema,
  type JobSummary,
  pageOnlyQuerySchema,
} from "./candidate-jobs.schemas.js";
import { CandidateJobsService } from "./candidate-jobs.service.js";
import { PAGE_DEFAULT, PAGE_MAX, pageSchema } from "./pagination.js";

/** Réponses propres au candidat (favoris, candidatures) : jamais de cache partagé ni conservé. */
const NO_STORE = "private, no-store";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string, status: number = HttpStatus.OK) =>
  ApiResponse({ status, description, schema: zodToOpenApi(schema) });
const uuidQuery = (name: string, description: string) =>
  ApiQuery({ name, required: false, description, schema: { type: "string", format: "uuid" } });
const pageParams = [
  ApiQuery({
    name: "cursor",
    required: false,
    description: "Curseur opaque `nextCursor` de la page précédente",
    schema: { type: "string" },
  }),
  ApiQuery({
    name: "limit",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: PAGE_MAX, default: PAGE_DEFAULT },
  }),
];
const withPage = (target: object, key: string | symbol, descriptor: PropertyDescriptor) => {
  for (const decorator of pageParams) decorator(target, key, descriptor);
};
const invalidQuery = problem(
  HttpStatus.BAD_REQUEST,
  "VALIDATION_FAILED : paramètre invalide ou inconnu, curseur illisible (invalid_cursor)",
);
const notFound = (description: string) =>
  problem(HttpStatus.NOT_FOUND, `NOT_FOUND : ${description}`);
const conflict = (description: string) => problem(HttpStatus.CONFLICT, `CONFLICT : ${description}`);

/**
 * Offres d'emploi vues par le candidat (`/v1/candidate/jobs`, CDC §6.4) : fil des offres disponibles (les plus
 * récentes d'abord ; la recommandation pondérée du §8 relève d'un lot dédié), recherche, filtres, détail.
 */
@ApiTags("candidate")
@Controller("candidate/jobs")
@CandidateOnly()
export class CandidateJobsController {
  constructor(@Inject(CandidateJobsService) private readonly service: CandidateJobsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ApiQuery({
    name: "q",
    required: false,
    description:
      "Mot-clé (2 à 64 caractères) : intitulé, description, missions, entreprise, métier ; insensible à la casse, aux accents et aux variantes arabes",
    schema: { type: "string", minLength: 2, maxLength: 64 },
  })
  @uuidQuery("occupationId", "Métier, ou famille de métiers (inclut ses métiers)")
  @uuidQuery("cityId", "Ville")
  @uuidQuery("regionId", "Région")
  @uuidQuery("contractTypeId", "Type de contrat")
  @ApiQuery({
    name: "maxExperienceYears",
    required: false,
    description: "Offres accessibles avec au plus N années d'expérience (0 : débutant)",
    schema: { type: "integer", minimum: 0, maximum: 50 },
  })
  @ApiQuery({ name: "remote", required: false, schema: { type: "boolean" } })
  @withPage
  @ok(pageSchema(jobSummarySchema), "Offres disponibles, les plus récentes d'abord")
  @invalidQuery
  async search(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Query(new ZodValidationPipe(jobSearchQuerySchema))
    query: z.output<typeof jobSearchQuerySchema>,
  ): Promise<{ items: JobSummary[]; nextCursor: string | null }> {
    return this.service.search(candidate, query);
  }

  @Get(":jobId")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ job: jobDetailSchema }), "Offre (disponibilité, favori, candidature du candidat)")
  @notFound("offre inexistante, brouillon, ou plus disponible sans lien avec le candidat")
  async detail(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<{ job: JobDetail }> {
    return { job: await this.service.detail(candidate, jobId) };
  }
}

/** Offres enregistrées par le candidat (`/v1/candidate/favorites`, §6.4 « enregistrer une offre »). */
@ApiTags("candidate")
@Controller("candidate/favorites")
@CandidateOnly()
export class CandidateFavoritesController {
  constructor(@Inject(CandidateJobsService) private readonly service: CandidateJobsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @withPage
  @ok(pageSchema(favoriteSchema), "Favoris du candidat, les plus récents d'abord")
  @invalidQuery
  async list(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Query(new ZodValidationPipe(pageOnlyQuerySchema)) query: z.output<typeof pageOnlyQuerySchema>,
  ): Promise<{ items: FavoriteView[]; nextCursor: string | null }> {
    return this.service.favorites(candidate, query);
  }

  /** Idempotent : 201 à l'ajout, 200 si l'offre était déjà enregistrée. */
  @Post(":jobId")
  @ok(
    z.object({ favorite: z.object({ jobOfferId: z.uuid(), createdAt: z.string() }) }),
    "Favori ajouté",
    HttpStatus.CREATED,
  )
  @ok(
    z.object({ favorite: z.object({ jobOfferId: z.uuid(), createdAt: z.string() }) }),
    "Favori déjà présent (aucun changement)",
  )
  @notFound("offre inexistante ou brouillon")
  @conflict(
    "profil de base à créer d'abord (profile.required), offre plus disponible (job_unavailable)",
  )
  async add(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ favorite: { jobOfferId: string; createdAt: string } }> {
    const { created, favorite } = await this.service.addFavorite(candidate, jobId);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return { favorite };
  }

  /** Idempotent : 204 même si l'offre n'était pas enregistrée. */
  @Delete(":jobId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Favori retiré (ou absent)" })
  async remove(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ): Promise<void> {
    await this.service.removeFavorite(candidate, jobId);
  }
}

/** Candidatures du candidat (`/v1/candidate/applications`, §6.4). */
@ApiTags("candidate")
@Controller("candidate/applications")
@CandidateOnly()
export class CandidateApplicationsController {
  constructor(@Inject(CandidateJobsService) private readonly service: CandidateJobsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @withPage
  @ok(pageSchema(applicationSchema), "Candidatures du candidat, les plus récentes d'abord")
  @invalidQuery
  async list(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Query(new ZodValidationPipe(pageOnlyQuerySchema)) query: z.output<typeof pageOnlyQuerySchema>,
  ): Promise<{ items: ApplicationView[]; nextCursor: string | null }> {
    return this.service.listApplications(candidate, query);
  }

  /** Candidature : offre, CV vidéo choisi (le sien, publié), CV PDF du candidat facultatif. */
  @Post()
  @ApiBody({ schema: zodToOpenApi(applicationInputSchema) })
  @ok(
    z.object({ application: applicationDetailSchema }),
    "Candidature envoyée (SENT)",
    HttpStatus.CREATED,
  )
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED : champ invalide ou inconnu ; offre ou CV vidéo introuvable (not_found)",
  )
  @conflict(
    "profil requis (profile.required), offre plus disponible (job_unavailable), déjà candidat (already_applied), candidature retirée (withdrawn), CV vidéo non publié (not_published), aucun CV PDF (cv_missing)",
  )
  async apply(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(applicationInputSchema))
    body: z.output<typeof applicationInputSchema>,
  ): Promise<{ application: ApplicationDetailView }> {
    return { application: await this.service.apply(candidate, body) };
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ application: applicationDetailSchema }), "Candidature, statut et historique")
  @notFound("candidature absente ou d'un autre candidat")
  async get(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ application: ApplicationDetailView }> {
    return { application: await this.service.getApplication(candidate, id) };
  }

  /** Retrait (statut WITHDRAWN) ; idempotent pour une candidature déjà retirée. */
  @Post(":id/withdraw")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ application: applicationDetailSchema }), "Candidature retirée")
  @notFound("candidature absente ou d'un autre candidat")
  @conflict("décision finale déjà prise : retenue ou refusée (not_withdrawable)")
  async withdraw(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ application: ApplicationDetailView }> {
    return { application: await this.service.withdraw(candidate, id) };
  }
}
