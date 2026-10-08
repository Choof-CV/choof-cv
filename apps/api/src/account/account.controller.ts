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
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { staffOf } from "../admin/admin.service.js";
import { AccountErasureService } from "./account-erasure.service.js";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { CurrentSession, SessionGuard } from "../auth/session.guard.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import { PROBLEM_CONTENT_TYPE, ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  adminDataRequestSchema,
  adminDataRequestsQuerySchema,
  type AdminDataRequestView,
  cancelDataRequestSchema,
  dataRequestSchema,
  type DataRequestView,
  deletionRequestSchema,
  type Preferences,
  preferencesSchema,
} from "./account.schemas.js";
import { AccountService } from "./account.service.js";

const NO_STORE = "private, no-store";
const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });

/**
 * Compte de la session (`/v1/account`, Lot 10) : préférence de langue (§6.1, §13) ; copie des données et demande de
 * suppression (§11, §15 « Suppression »). Le compte est TOUJOURS celui de la session.
 */
@ApiTags("account")
@Controller("account")
@UseGuards(SessionGuard)
@ApiBearerAuth()
@problem(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED : session absente, invalide, expirée ou révoquée")
export class AccountController {
  constructor(@Inject(AccountService) private readonly accounts: AccountService) {}

  @Get("preferences")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Langue choisie (null : non choisie)",
    schema: zodToOpenApi(preferencesSchema),
  })
  async preferences(@CurrentSession() session: AuthenticatedSession): Promise<Preferences> {
    return this.accounts.preferences(session);
  }

  @Put("preferences")
  @ApiBody({ schema: zodToOpenApi(preferencesSchema) })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Préférences enregistrées",
    schema: zodToOpenApi(preferencesSchema),
  })
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED")
  async setPreferences(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(preferencesSchema)) input: z.output<typeof preferencesSchema>,
  ): Promise<Preferences> {
    return this.accounts.setPreferences(session, input);
  }

  @Get("data-export")
  @Header("Cache-Control", NO_STORE)
  @Header("Content-Disposition", 'attachment; filename="choofcv-donnees.json"')
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Copie des données du compte (JSON), demande tracée",
  })
  @problem(HttpStatus.FORBIDDEN, "FORBIDDEN : compte d'administration")
  async export(@CurrentSession() session: AuthenticatedSession): Promise<Record<string, unknown>> {
    return this.accounts.export(session);
  }

  @Get("data-requests")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Mes demandes (copie, suppression)",
    schema: zodToOpenApi(z.object({ items: z.array(dataRequestSchema) })),
  })
  @problem(HttpStatus.FORBIDDEN, "FORBIDDEN : compte d'administration")
  async requests(
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<{ items: DataRequestView[] }> {
    return { items: await this.accounts.requests(session) };
  }

  @Post("deletion-request")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBody({ schema: zodToOpenApi(deletionRequestSchema) })
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    description: "Suppression demandée : compte inactif, sessions révoquées, demande tracée",
    schema: zodToOpenApi(z.object({ request: dataRequestSchema })),
  })
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED ; password.invalid_password")
  @problem(HttpStatus.FORBIDDEN, "FORBIDDEN : compte d'administration")
  async requestDeletion(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(deletionRequestSchema))
    input: z.output<typeof deletionRequestSchema>,
  ): Promise<{ request: DataRequestView }> {
    return { request: await this.accounts.requestDeletion(session, input.password) };
  }
}

/** Demandes sur les données (`/v1/admin/data-requests`, §11, §15) : suivi et annulation, ADMIN seulement. */
@ApiTags("admin")
@Controller("admin/data-requests")
@StaffOnly("ADMIN")
export class AdminDataRequestsController {
  constructor(
    @Inject(AccountService) private readonly accounts: AccountService,
    @Inject(AccountErasureService) private readonly erasure: AccountErasureService,
  ) {}

  @Post(":id/erase")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(z.strictObject({ confirmRequestId: z.uuid() })) })
  @ApiResponse({
    status: 200,
    description:
      "Effacement définitif local ; completed=false tant que des médias restent à supprimer",
  })
  async erase(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.strictObject({ confirmRequestId: z.uuid() })))
    input: { confirmRequestId: string },
  ) {
    if (input.confirmRequestId !== id)
      throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED);
    return this.erasure.erase(id, staffOf(session).userId);
  }

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Demandes, les plus récentes d'abord",
    schema: zodToOpenApi(pageSchema(adminDataRequestSchema)),
  })
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED")
  async list(
    @Query(new ZodValidationPipe(adminDataRequestsQuerySchema))
    query: z.output<typeof adminDataRequestsQuerySchema>,
  ): Promise<{ items: AdminDataRequestView[]; nextCursor: string | null }> {
    return this.accounts.adminRequests(query);
  }

  @Post(":id/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(cancelDataRequestSchema) })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Demande de suppression annulée, compte réactivé",
    schema: zodToOpenApi(z.object({ request: adminDataRequestSchema })),
  })
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND")
  @problem(HttpStatus.CONFLICT, "CONFLICT : status.invalid_status")
  async cancel(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelDataRequestSchema))
    input: z.output<typeof cancelDataRequestSchema>,
  ): Promise<{ request: AdminDataRequestView }> {
    return { request: await this.accounts.cancel(staffOf(session), id, input.reason) };
  }
}
