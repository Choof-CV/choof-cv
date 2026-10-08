import { Controller, Get, Header, HttpStatus, Inject, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { z } from "zod";
import { Roles, RolesGuard } from "../auth/roles.guard.js";
import { SessionGuard } from "../auth/session.guard.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  citiesQuerySchema,
  cityItemSchema,
  type CityItem,
  listOf,
  occupationItemSchema,
  type OccupationItem,
  occupationsQuerySchema,
  referentialItemSchema,
  type ReferentialItem,
  skillsQuerySchema,
} from "./referentials.schemas.js";
import { ReferentialsRepository } from "./referentials.repository.js";

/** Cache privé du client uniquement (réponses propres à un utilisateur authentifié, jamais de cache partagé). */
const CACHE = "private, max-age=300";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string) =>
  ApiResponse({ status: HttpStatus.OK, description, schema: zodToOpenApi(listOf(schema)) });
const qParam = ApiQuery({
  name: "q",
  required: false,
  description:
    "Recherche (2 à 64 caractères) dans les libellés FR/AR, insensible à la casse, aux accents et aux variantes arabes",
  schema: { type: "string", minLength: 2, maxLength: 64 },
});
const limitParam = ApiQuery({
  name: "limit",
  required: false,
  schema: { type: "integer", minimum: 1, maximum: 100, default: 50 },
});

type Items<T> = { items: T[] };

/**
 * Référentiels (`/v1/referentials`, lecture seule) : lignes actives uniquement, tri déterministe
 * (ordre d'affichage, libellé français, code). Session obligatoire, rôles CANDIDAT et RECRUTEUR.
 */
@ApiTags("referentials")
@ApiBearerAuth()
@Controller("referentials")
@UseGuards(SessionGuard, RolesGuard)
@Roles("CANDIDATE", "RECRUITER")
@problem(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED : session absente, invalide, expirée ou révoquée")
export class ReferentialsController {
  @Get("responsibility-levels")
  @Header("Cache-Control", CACHE)
  @ok(referentialItemSchema, "Niveaux de responsabilité actifs configurés")
  async responsibilityLevels(): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSimple("responsibility_levels") };
  }

  @Get("education-domains")
  @Header("Cache-Control", CACHE)
  @ok(referentialItemSchema, "Domaines de formation actifs configurés")
  async educationDomains(): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSimple("education_domains") };
  }
  constructor(
    @Inject(ReferentialsRepository) private readonly referentials: ReferentialsRepository,
  ) {}

  @Get("regions")
  @Header("Cache-Control", CACHE)
  @ok(referentialItemSchema, "Régions actives")
  async regions(): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSimple("regions") };
  }

  @Get("cities")
  @Header("Cache-Control", CACHE)
  @ApiQuery({ name: "regionId", required: false, schema: { type: "string", format: "uuid" } })
  @qParam
  @limitParam
  @ok(cityItemSchema, "Villes actives (sans coordonnées)")
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED")
  async cities(
    @Query(new ZodValidationPipe(citiesQuerySchema)) query: z.output<typeof citiesQuerySchema>,
  ): Promise<Items<CityItem>> {
    return { items: await this.referentials.listCities(query) };
  }

  @Get("occupations")
  @Header("Cache-Control", CACHE)
  @qParam
  @ApiQuery({
    name: "kind",
    required: false,
    schema: { type: "string", enum: ["FAMILY", "OCCUPATION"] },
  })
  @ApiQuery({ name: "parentId", required: false, schema: { type: "string", format: "uuid" } })
  @limitParam
  @ok(occupationItemSchema, "Familles et métiers actifs")
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED")
  async occupations(
    @Query(new ZodValidationPipe(occupationsQuerySchema))
    query: z.output<typeof occupationsQuerySchema>,
  ): Promise<Items<OccupationItem>> {
    return { items: await this.referentials.listOccupations(query) };
  }

  @Get("skills")
  @Header("Cache-Control", CACHE)
  @qParam
  @limitParam
  @ok(referentialItemSchema, "Compétences validées (APPROVED) et actives")
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED")
  async skills(
    @Query(new ZodValidationPipe(skillsQuerySchema)) query: z.output<typeof skillsQuerySchema>,
  ): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSkills(query) };
  }

  @Get("languages")
  @Header("Cache-Control", CACHE)
  @ok(referentialItemSchema, "Langues actives (code ISO 639)")
  async languages(): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSimple("languages") };
  }

  @Get("education-levels")
  @Header("Cache-Control", CACHE)
  @ok(referentialItemSchema, "Niveaux d'études actifs, dans l'ordre de l'échelle")
  async educationLevels(): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSimple("education_levels") };
  }

  @Get("contract-types")
  @Header("Cache-Control", CACHE)
  @ok(referentialItemSchema, "Types de contrat actifs")
  async contractTypes(): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSimple("contract_types") };
  }

  /** Secteurs d'activité (§7.1 fiche entreprise, §7.3) : ajouté au Lot 4. */
  @Get("sectors")
  @Header("Cache-Control", CACHE)
  @ok(referentialItemSchema, "Secteurs d'activité actifs")
  async sectors(): Promise<Items<ReferentialItem>> {
    return { items: await this.referentials.listSimple("sectors") };
  }
}
