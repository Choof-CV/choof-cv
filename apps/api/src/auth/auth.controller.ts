import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Query,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { clientInfo } from "../analytics/analytics.store.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  forgotPasswordSchema,
  loginSchema,
  meSchema,
  registerSchema,
  resendSchema,
  resetPasswordSchema,
  sessionGrantedSchema,
  verificationPendingSchema,
  verifySchema,
  consentSnapshotsSchema,
} from "./auth.schemas.js";
import {
  type AuthenticatedSession,
  AuthService,
  type SessionGranted,
  type UserView,
  type VerificationPending,
} from "./auth.service.js";
import { CurrentSession, SessionGuard } from "./session.guard.js";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });

/** Authentification MVP (`/v1/auth`) : inscription, vérification, connexion, session, déconnexion. */
@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Get("consent-documents")
  @Header("Cache-Control", "no-store")
  @ApiResponse({ status: 200, schema: zodToOpenApi(consentSnapshotsSchema) })
  async consentDocuments(
    @Query(new ZodValidationPipe(z.strictObject({ language: z.enum(["fr", "ar"]).default("fr") })))
    query: {
      language: "fr" | "ar";
    },
  ): Promise<z.infer<typeof consentSnapshotsSchema>> {
    return { items: await this.auth.consentSnapshots(query.language) };
  }

  @Post("register")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    description: "Compte créé (ou inscription renouvelée), code de vérification envoyé",
    schema: zodToOpenApi(verificationPendingSchema),
  })
  @problem(400, "VALIDATION_FAILED")
  @problem(409, "IDENTIFIER_ALREADY_REGISTERED")
  @problem(429, "TOO_MANY_REQUESTS (extension retryAfterSeconds)")
  register(
    @Body(new ZodValidationPipe(registerSchema)) body: z.output<typeof registerSchema>,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<VerificationPending> {
    return this.auth.register({ ...body, platform: clientInfo(headers).platform });
  }

  @Post("verify")
  @HttpCode(HttpStatus.OK)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Compte vérifié, session ouverte",
    schema: zodToOpenApi(sessionGrantedSchema),
  })
  @problem(
    400,
    "VERIFICATION_CODE_INVALID (extension remainingAttempts) ou VERIFICATION_CODE_EXPIRED",
  )
  verify(
    @Body(new ZodValidationPipe(verifySchema)) body: z.output<typeof verifySchema>,
  ): Promise<SessionGranted> {
    return this.auth.verify(body.identifier, body.code);
  }

  @Post("resend-code")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    description: "Nouveau code envoyé si une inscription est en attente",
    schema: zodToOpenApi(verificationPendingSchema),
  })
  @problem(429, "TOO_MANY_REQUESTS (extension retryAfterSeconds)")
  resendCode(
    @Body(new ZodValidationPipe(resendSchema)) body: z.output<typeof resendSchema>,
  ): Promise<VerificationPending> {
    return this.auth.resendCode(body.identifier);
  }

  @Post("password/forgot")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    description:
      "Code de réinitialisation envoyé si le compte existe et est actif (réponse identique sinon, §9.2)",
    schema: zodToOpenApi(verificationPendingSchema),
  })
  @problem(400, "VALIDATION_FAILED")
  @problem(503, "VERIFICATION_DELIVERY_UNAVAILABLE")
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) body: z.output<typeof forgotPasswordSchema>,
  ): Promise<VerificationPending> {
    return this.auth.forgotPassword(body.identifier);
  }

  @Post("password/reset")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: "Mot de passe remplacé ; toutes les sessions du compte sont révoquées",
  })
  @problem(
    400,
    "VALIDATION_FAILED ; VERIFICATION_CODE_INVALID (remainingAttempts) ; VERIFICATION_CODE_EXPIRED",
  )
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema)) body: z.output<typeof resetPasswordSchema>,
  ): Promise<void> {
    await this.auth.resetPassword(body.identifier, body.code, body.password);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Session ouverte",
    schema: zodToOpenApi(sessionGrantedSchema),
  })
  @problem(401, "INVALID_CREDENTIALS")
  @problem(
    403,
    "ACCOUNT_NOT_VERIFIED ; ACCOUNT_SUSPENDED (compte suspendu par l'administration) ; ACCOUNT_DELETION_PENDING",
  )
  @problem(429, "TOO_MANY_REQUESTS (compte verrouillé, extension retryAfterSeconds)")
  login(
    @Body(new ZodValidationPipe(loginSchema)) body: z.output<typeof loginSchema>,
  ): Promise<SessionGranted> {
    return this.auth.login(body.identifier, body.password);
  }

  @Get("me")
  @UseGuards(SessionGuard)
  @ApiBearerAuth()
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Compte de la session",
    schema: zodToOpenApi(meSchema),
  })
  @problem(401, "UNAUTHORIZED")
  me(@CurrentSession() session: AuthenticatedSession): { user: UserView } {
    return { user: session.user };
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionGuard)
  @ApiBearerAuth()
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Session révoquée" })
  @problem(401, "UNAUTHORIZED")
  async logout(@CurrentSession() session: AuthenticatedSession): Promise<void> {
    await this.auth.logout(session.sessionId);
  }
}
