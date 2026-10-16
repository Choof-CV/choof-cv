import {
  Controller,
  Get,
  Header,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  StreamableFile,
} from "@nestjs/common";
import { ApiProduces, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { PHOTO_TYPES } from "../media/file-inspection.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import { companySpaceSchema, type CompanySpaceView } from "./company-space.schemas.js";
import { CompanySpaceService } from "./company-space.service.js";

const NO_STORE = "private, no-store";
const notFound = ApiResponse({
  status: HttpStatus.NOT_FOUND,
  description: "NOT_FOUND : entreprise inconnue, refusée, restreinte ou bloquée",
  content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
});

/**
 * Espace de l'entreprise vu par le candidat (`/v1/candidate/companies/{id}`, CDC §7.1, §9.4) : fiche publique (sans
 * représentant ni coordonnées), offres disponibles, Speed Meetings à venir, logo.
 */
@ApiTags("candidate")
@Controller("candidate/companies")
@CandidateOnly()
export class CandidateCompanySpaceController {
  constructor(@Inject(CompanySpaceService) private readonly spaces: CompanySpaceService) {}

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Fiche publique, offres disponibles et événements à venir",
    schema: zodToOpenApi(z.object({ company: companySpaceSchema })),
  })
  @notFound
  async get(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ company: CompanySpaceView }> {
    return { company: await this.spaces.get(candidate, id) };
  }

  @Get(":id/logo")
  @Header("Cache-Control", NO_STORE)
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Logo de l'entreprise" })
  @notFound
  async logo(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const content = await this.spaces.logo(candidate, id);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }
}
