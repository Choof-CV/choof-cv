import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { z } from "zod";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  loginSchema,
  meSchema,
  registerSchema,
  resendSchema,
  sessionGrantedSchema,
  verificationPendingSchema,
  verifySchema,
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
  ): Promise<VerificationPending> {
    return this.auth.register(body);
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

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Session ouverte",
    schema: zodToOpenApi(sessionGrantedSchema),
  })
  @problem(401, "INVALID_CREDENTIALS")
  @problem(403, "ACCOUNT_NOT_VERIFIED")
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
