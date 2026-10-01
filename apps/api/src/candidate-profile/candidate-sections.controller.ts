import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from "@nestjs/common";
import { ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import { CandidateSectionsService } from "./candidate-sections.service.js";
import {
  type EducationView,
  educationInputSchema,
  educationSchema,
  type ExperienceView,
  experienceInputSchema,
  experienceSchema,
  type LanguageView,
  languageInputSchema,
  languageLevelSchema,
  languageSchema,
  type SkillProposalView,
  skillProposalInputSchema,
  skillProposalSchema,
  type SkillView,
  skillInputSchema,
  skillSchema,
} from "./candidate-sections.schemas.js";

type Items<T> = { items: T[] };

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const listResponse = (schema: z.ZodType, description: string) =>
  ApiResponse({
    status: HttpStatus.OK,
    description,
    schema: zodToOpenApi(z.object({ items: z.array(schema) })),
  });
const itemResponse = (status: number, key: string, schema: z.ZodType, description: string) =>
  ApiResponse({ status, description, schema: zodToOpenApi(z.object({ [key]: schema })) });
const deleted = ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Élément supprimé" });
const invalid = problem(
  HttpStatus.BAD_REQUEST,
  "VALIDATION_FAILED (champ invalide ou inconnu, référentiel inconnu ou inactif) ; BAD_REQUEST (identifiant mal formé)",
);
const notFound = problem(
  HttpStatus.NOT_FOUND,
  "NOT_FOUND : élément absent ou appartenant à un autre candidat (réponses identiques)",
);
const conflict = (extra: string) =>
  problem(
    HttpStatus.CONFLICT,
    `CONFLICT : profil de base à créer d'abord (profile.required), nombre maximal atteint (limit_reached)${extra}`,
  );

/**
 * Expériences professionnelles du candidat connecté (`/v1/candidate/experiences`, CDC §6.2).
 * Aucun identifiant de candidat : l'identifiant d'URL désigne un élément, cherché parmi ceux du compte.
 */
@ApiTags("candidate")
@Controller("candidate/experiences")
@CandidateOnly()
export class CandidateExperiencesController {
  constructor(
    @Inject(CandidateSectionsService) private readonly sections: CandidateSectionsService,
  ) {}

  @Get()
  @listResponse(experienceSchema, "Expériences : actuelles d'abord, puis début décroissant")
  async list(@CurrentCandidate() candidate: CandidateIdentity): Promise<Items<ExperienceView>> {
    return { items: await this.sections.listExperiences(candidate) };
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(experienceInputSchema) })
  @itemResponse(HttpStatus.CREATED, "experience", experienceSchema, "Expérience ajoutée")
  @invalid
  @conflict("")
  async add(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(experienceInputSchema))
    body: z.output<typeof experienceInputSchema>,
  ): Promise<{ experience: ExperienceView }> {
    return { experience: await this.sections.addExperience(candidate, body) };
  }

  /** PUT : remplacement complet de l'expérience. */
  @Put(":id")
  @ApiBody({ schema: zodToOpenApi(experienceInputSchema) })
  @itemResponse(HttpStatus.OK, "experience", experienceSchema, "Expérience modifiée")
  @invalid
  @notFound
  async replace(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(experienceInputSchema))
    body: z.output<typeof experienceInputSchema>,
  ): Promise<{ experience: ExperienceView }> {
    return { experience: await this.sections.replaceExperience(candidate, id, body) };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @deleted
  @notFound
  async remove(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.sections.removeExperience(candidate, id);
  }
}

/** Formations — diplômes et certifications — du candidat connecté (`/v1/candidate/educations`). */
@ApiTags("candidate")
@Controller("candidate/educations")
@CandidateOnly()
export class CandidateEducationsController {
  constructor(
    @Inject(CandidateSectionsService) private readonly sections: CandidateSectionsService,
  ) {}

  @Get()
  @listResponse(educationSchema, "Formations : années de fin puis de début décroissantes")
  async list(@CurrentCandidate() candidate: CandidateIdentity): Promise<Items<EducationView>> {
    return { items: await this.sections.listEducations(candidate) };
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(educationInputSchema) })
  @itemResponse(HttpStatus.CREATED, "education", educationSchema, "Formation ajoutée")
  @invalid
  @conflict("")
  async add(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(educationInputSchema)) body: z.output<typeof educationInputSchema>,
  ): Promise<{ education: EducationView }> {
    return { education: await this.sections.addEducation(candidate, body) };
  }

  /** PUT : remplacement complet de la formation. */
  @Put(":id")
  @ApiBody({ schema: zodToOpenApi(educationInputSchema) })
  @itemResponse(HttpStatus.OK, "education", educationSchema, "Formation modifiée")
  @invalid
  @notFound
  async replace(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(educationInputSchema)) body: z.output<typeof educationInputSchema>,
  ): Promise<{ education: EducationView }> {
    return { education: await this.sections.replaceEducation(candidate, id, body) };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @deleted
  @notFound
  async remove(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.sections.removeEducation(candidate, id);
  }
}

/**
 * Compétences du candidat connecté (`/v1/candidate/skills`) : tags du référentiel `skills`, validés
 * (APPROVED) et actifs uniquement. La recherche passe par `GET /v1/referentials/skills?q=`.
 */
@ApiTags("candidate")
@Controller("candidate/skills")
@CandidateOnly()
export class CandidateSkillsController {
  constructor(
    @Inject(CandidateSectionsService) private readonly sections: CandidateSectionsService,
  ) {}

  @Get()
  @listResponse(skillSchema, "Compétences, dans l'ordre d'ajout")
  async list(@CurrentCandidate() candidate: CandidateIdentity): Promise<Items<SkillView>> {
    return { items: await this.sections.listSkills(candidate) };
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(skillInputSchema) })
  @itemResponse(HttpStatus.CREATED, "skill", skillSchema, "Compétence ajoutée")
  @invalid
  @conflict(", compétence déjà ajoutée (already_added)")
  async add(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(skillInputSchema)) body: z.output<typeof skillInputSchema>,
  ): Promise<{ skill: SkillView }> {
    return { skill: await this.sections.addSkill(candidate, body.skillId) };
  }

  @Delete(":skillId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @deleted
  @notFound
  async remove(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("skillId", ParseUUIDPipe) skillId: string,
  ): Promise<void> {
    await this.sections.removeSkill(candidate, skillId);
  }
}

/**
 * Propositions de compétences du candidat connecté (`/v1/candidate/skill-proposals`, CDC §6.2 « ajout
 * manuel contrôlé ») : compétences absentes du catalogue, créées PENDING. Elles ne font partie ni du
 * catalogue `skills` ni des compétences du profil ; leur modération relève d'un lot Admin ultérieur.
 */
@ApiTags("candidate")
@Controller("candidate/skill-proposals")
@CandidateOnly()
export class CandidateSkillProposalsController {
  constructor(
    @Inject(CandidateSectionsService) private readonly sections: CandidateSectionsService,
  ) {}

  @Get()
  @listResponse(skillProposalSchema, "Propositions du candidat, la plus récente d'abord")
  async list(@CurrentCandidate() candidate: CandidateIdentity): Promise<Items<SkillProposalView>> {
    return { items: await this.sections.listSkillProposals(candidate) };
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(skillProposalInputSchema) })
  @itemResponse(HttpStatus.CREATED, "proposal", skillProposalSchema, "Proposition créée (PENDING)")
  @invalid
  @conflict(
    ", compétence déjà au catalogue (in_catalog), proposition équivalente en attente ou acceptée (already_proposed)",
  )
  async add(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(skillProposalInputSchema))
    body: z.output<typeof skillProposalInputSchema>,
  ): Promise<{ proposal: SkillProposalView }> {
    return { proposal: await this.sections.addSkillProposal(candidate, body.label) };
  }

  /** Retrait d'une proposition en attente ou refusée (409 not_withdrawable si elle est acceptée). */
  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @deleted
  @notFound
  @problem(HttpStatus.CONFLICT, "CONFLICT : proposition acceptée, non retirable (not_withdrawable)")
  async remove(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.sections.removeSkillProposal(candidate, id);
  }
}

/** Langues et niveau déclaré du candidat connecté (`/v1/candidate/languages`), référentiel `languages`. */
@ApiTags("candidate")
@Controller("candidate/languages")
@CandidateOnly()
export class CandidateLanguagesController {
  constructor(
    @Inject(CandidateSectionsService) private readonly sections: CandidateSectionsService,
  ) {}

  @Get()
  @listResponse(languageSchema, "Langues déclarées, dans l'ordre d'ajout")
  async list(@CurrentCandidate() candidate: CandidateIdentity): Promise<Items<LanguageView>> {
    return { items: await this.sections.listLanguages(candidate) };
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(languageInputSchema) })
  @itemResponse(HttpStatus.CREATED, "language", languageSchema, "Langue déclarée")
  @invalid
  @conflict(", langue déjà déclarée (already_added)")
  async add(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(languageInputSchema)) body: z.output<typeof languageInputSchema>,
  ): Promise<{ language: LanguageView }> {
    return {
      language: await this.sections.addLanguage(candidate, body.languageId, body.level),
    };
  }

  /** PUT : nouveau niveau déclaré de la langue. */
  @Put(":languageId")
  @ApiBody({ schema: zodToOpenApi(languageLevelSchema) })
  @itemResponse(HttpStatus.OK, "language", languageSchema, "Niveau modifié")
  @invalid
  @notFound
  async changeLevel(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("languageId", ParseUUIDPipe) languageId: string,
    @Body(new ZodValidationPipe(languageLevelSchema)) body: z.output<typeof languageLevelSchema>,
  ): Promise<{ language: LanguageView }> {
    return { language: await this.sections.changeLanguageLevel(candidate, languageId, body.level) };
  }

  @Delete(":languageId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @deleted
  @notFound
  async remove(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("languageId", ParseUUIDPipe) languageId: string,
  ): Promise<void> {
    await this.sections.removeLanguage(candidate, languageId);
  }
}
