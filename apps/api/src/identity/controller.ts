import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Put,
  Req,
  Query,
} from "@nestjs/common";
import { LOCAL_LEGAL, localConsentDocuments } from "./legal-documents.js";
import { fail } from "../speed-meetings/service.js";
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import { BUSINESS_PORT, type BusinessPort } from "./business-port.js";
import { IdentityService } from "./service.js";
import {
  signupSchema,
  loginSchema,
  verifySchema,
  resetSchema,
  challengeRequestSchema,
  candidateProfileSchema,
  companyProfileSchema,
  companyDecisionSchema,
} from "./model.js";

@ApiTags("identity")
@Controller("auth")
export class IdentityController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Optional() @Inject(BUSINESS_PORT) private readonly business?: BusinessPort,
  ) {}
  private async limit(req: Request) {
    await this.identity.throttle(`address:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`, 30);
  }
  @Get("legal")
  legal() {
    return LOCAL_LEGAL;
  }
  @Get("consent-documents")
  async consentDocuments(
    @Query("language", new ZodValidationPipe(z.enum(["fr", "ar"]).default("fr")))
    language: "fr" | "ar",
  ) {
    return this.business?.consentDocuments
      ? this.business.consentDocuments(language)
      : localConsentDocuments(language);
  }
  @Post("signup")
  @ApiBody({ schema: zodToOpenApi(signupSchema) })
  async signup(
    @Req() req: Request,
    @Body(new ZodValidationPipe(signupSchema)) body: z.infer<typeof signupSchema>,
  ) {
    await this.limit(req);
    const documents = await this.consentDocuments(body.language);
    const ids = body.consentDocuments;
    const supplied = ids ? [ids.terms, ids.privacy, ids.dataProcessing] : null;
    if (supplied && documents.items.some((doc, i) => doc.id !== supplied[i]))
      fail(409, "CONSENT_DOCUMENT_CHANGED");
    if (!supplied && documents.items.some((doc) => !doc.body.startsWith("CHOOFCV_LOCAL_DEMO_ONLY")))
      fail(400, "CONSENT_DOCUMENT_REQUIRED");
    return this.identity.signup(body, documents.items);
  }
  @Post("verify")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(verifySchema) })
  async verify(
    @Req() req: Request,
    @Body(new ZodValidationPipe(verifySchema)) body: z.infer<typeof verifySchema>,
  ) {
    await this.limit(req);
    return this.identity.verify(body.challengeId, body.code);
  }
  @Post("resend")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(challengeRequestSchema) })
  async resend(
    @Req() req: Request,
    @Body(new ZodValidationPipe(challengeRequestSchema))
    body: z.infer<typeof challengeRequestSchema>,
  ) {
    await this.limit(req);
    return this.identity.requestCode(body.email, "verify");
  }
  @Post("login")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(loginSchema) })
  async login(
    @Req() req: Request,
    @Body(new ZodValidationPipe(loginSchema)) body: z.infer<typeof loginSchema>,
  ) {
    await this.limit(req);
    return this.identity.login(body.email, body.password);
  }
  @Post("forgot-password")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(challengeRequestSchema) })
  async forgot(
    @Req() req: Request,
    @Body(new ZodValidationPipe(challengeRequestSchema))
    body: z.infer<typeof challengeRequestSchema>,
  ) {
    await this.limit(req);
    return this.identity.requestCode(body.email, "reset");
  }
  @Post("reset-password")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(resetSchema) })
  async reset(
    @Req() req: Request,
    @Body(new ZodValidationPipe(resetSchema)) body: z.infer<typeof resetSchema>,
  ) {
    await this.limit(req);
    return this.identity.reset(body.challengeId, body.code, body.password);
  }
  @Post("logout")
  @HttpCode(200)
  @ApiBearerAuth()
  async logout(@Headers("authorization") header?: string) {
    return this.identity.logout(header);
  }
  @Get("me")
  @ApiBearerAuth()
  async me(@Headers("authorization") header?: string) {
    return this.identity.me(await this.identity.authenticate(header));
  }
}

@ApiTags("profiles")
@ApiBearerAuth()
@Controller("profiles")
export class ProfileController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Optional() @Inject(BUSINESS_PORT) private readonly business?: BusinessPort,
  ) {}
  @Put("candidate")
  @ApiBody({ schema: zodToOpenApi(candidateProfileSchema) })
  async candidate(
    @Headers("authorization") header: string | undefined,
    @Body(new ZodValidationPipe(candidateProfileSchema))
    body: z.infer<typeof candidateProfileSchema>,
  ) {
    return this.identity.candidateProfile(await this.identity.authenticate(header), body);
  }
  @Put("company")
  @ApiBody({ schema: zodToOpenApi(companyProfileSchema) })
  async company(
    @Headers("authorization") header: string | undefined,
    @Body(new ZodValidationPipe(companyProfileSchema)) body: z.infer<typeof companyProfileSchema>,
  ) {
    return this.identity.companyProfile(await this.identity.authenticate(header), body);
  }
  @Get("companies")
  @ApiOperation({ summary: "Admin: review registered companies" })
  async companies(@Headers("authorization") header: string | undefined) {
    return this.identity.companies(await this.identity.authenticate(header));
  }
  @Post("companies/:id/verification")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(companyDecisionSchema) })
  async verification(
    @Headers("authorization") header: string | undefined,
    @Param("id", new ZodValidationPipe(z.uuid())) id: string,
    @Body(new ZodValidationPipe(companyDecisionSchema)) body: z.infer<typeof companyDecisionSchema>,
  ) {
    const actor = await this.identity.authenticate(header);
    if (this.business?.verifyCompany)
      return this.business.verifyCompany(actor, id, body.status, body.reason);
    return this.identity.verifyCompany(actor, id, body.status, body.reason);
  }
}
