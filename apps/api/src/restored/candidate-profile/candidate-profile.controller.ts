import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Put } from "@nestjs/common";
import { ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import { CandidateProfileService } from "./candidate-profile.service.js";
import {
  searchPreferencesSchema,
  searchPreferencesResponseSchema,
  type SearchPreferences,
} from "./search-preferences.schemas.js";
import {
  type ProfileView,
  profileInputSchema,
  profileResponseSchema,
} from "./candidate-profile.schemas.js";

/**
 * Profil de base du candidat connecté (`/v1/candidate/profile`, CDC §6.2). Aucun identifiant de candidat
 * dans l'URL : la ressource est toujours celle du compte de la session (`@CurrentCandidate()`).
 */
@ApiTags("candidate")
@Controller("candidate/profile")
@CandidateOnly()
export class CandidateProfileController {
  constructor(
    @Inject(CandidateProfileService) private readonly profiles: CandidateProfileService,
  ) {}

  @Get("preferences")
  @ApiResponse({ status: 200, schema: zodToOpenApi(searchPreferencesResponseSchema) })
  async preferences(
    @CurrentCandidate() candidate: CandidateIdentity,
  ): Promise<{ preferences: SearchPreferences }> {
    return { preferences: await this.profiles.preferences(candidate) };
  }
  @Put("preferences")
  @ApiBody({ schema: zodToOpenApi(searchPreferencesSchema) })
  @ApiResponse({ status: 200, schema: zodToOpenApi(searchPreferencesResponseSchema) })
  async savePreferences(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(searchPreferencesSchema)) input: SearchPreferences,
  ): Promise<{ preferences: SearchPreferences }> {
    return { preferences: await this.profiles.savePreferences(candidate, input) };
  }

  @Get()
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Profil de base du candidat connecté ; `profile: null` s'il n'est pas encore créé",
    schema: zodToOpenApi(profileResponseSchema),
  })
  async get(
    @CurrentCandidate() candidate: CandidateIdentity,
  ): Promise<{ profile: ProfileView | null }> {
    return { profile: await this.profiles.get(candidate) };
  }

  /** PUT : remplacement complet et idempotent du profil de base (création au premier appel). */
  @Put()
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(profileInputSchema) })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Profil de base créé ou mis à jour",
    schema: zodToOpenApi(profileResponseSchema),
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description:
      "VALIDATION_FAILED (champ invalide, champ inconnu, ville ou région inconnue ou inactive)",
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  })
  async save(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(profileInputSchema)) body: z.output<typeof profileInputSchema>,
  ): Promise<{ profile: ProfileView }> {
    return { profile: await this.profiles.save(candidate, body) };
  }
}
