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
  Query,
  Res,
  VERSION_NEUTRAL,
} from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import { createMeetingSchema, decisionSchema, DEMO_ACCOUNTS, type MeetingInput } from "./model.js";
import { SpeedMeetingService } from "./service.js";
import { IdentityService } from "../identity/service.js";
import { fail } from "./service.js";

export const ICE_SERVERS = Symbol("SPEED_MEETING_ICE_SERVERS");
const loginSchema = z
  .object({ accountId: z.enum(["recruiter", "amina", "youssef", "salma"]) })
  .strict();
const inviteSchema = z
  .object({
    candidateIds: z.array(z.string().min(1).max(100)).min(1).max(100),
  })
  .strict();
const statusSchema = z.object({ status: z.enum(["open", "closed", "cancelled"]) }).strict();
const finishSchema = z
  .object({ decision: decisionSchema, note: z.string().trim().max(2000).default("") })
  .strict();
const signalSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("offer"),
      payload: z.object({ type: z.literal("offer"), sdp: z.string().max(60_000) }).strict(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("answer"),
      payload: z.object({ type: z.literal("answer"), sdp: z.string().max(60_000) }).strict(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("ice"),
      payload: z
        .object({
          candidate: z.string().max(4096),
          sdpMid: z.string().max(100).nullable().optional(),
          sdpMLineIndex: z.number().int().min(0).max(100).nullable().optional(),
          usernameFragment: z.string().max(256).nullable().optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ kind: z.literal("leave"), payload: z.null() }).strict(),
  z.object({ kind: z.literal("renegotiate"), payload: z.null() }).strict(),
]);
const cursorSchema = z.coerce.number().int().min(0).max(500).default(0);

@ApiTags("speed-meetings")
@ApiBearerAuth()
@Controller("speed-meetings")
export class SpeedMeetingController {
  constructor(
    @Inject(SpeedMeetingService) private readonly service: SpeedMeetingService,
    @Inject(ICE_SERVERS) private readonly iceServers: unknown[],
    @Optional() @Inject(IdentityService) private readonly identity?: IdentityService,
  ) {}

  private actor(header?: string) {
    return this.identity
      ? this.identity.authenticate(header)
      : Promise.resolve(this.service.authenticate(header));
  }

  @Get("accounts")
  @ApiOperation({
    summary: "Authorized candidate directory; fictional accounts only in explicit demo mode",
  })
  async accounts(@Headers("authorization") header: string | undefined) {
    if (this.identity) return this.identity.candidates(await this.actor(header));
    return DEMO_ACCOUNTS;
  }

  @Post("session")
  @HttpCode(200)
  @ApiOperation({ summary: "Open a fictional local demo session", security: [] })
  @ApiBody({ schema: zodToOpenApi(loginSchema) })
  login(@Body(new ZodValidationPipe(loginSchema)) body: z.infer<typeof loginSchema>) {
    if (this.identity) fail(403, "DEMO_DISABLED");
    return this.service.login(body.accountId);
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@Headers("authorization") header: string | undefined) {
    await this.actor(header);
    if (this.identity) return this.identity.logout(header);
    this.service.logout(header);
    return { ok: true };
  }

  @Get()
  async list(@Headers("authorization") header: string | undefined) {
    return this.service.list(await this.actor(header));
  }

  @Get("notifications")
  async notifications(@Headers("authorization") header: string | undefined) {
    return this.service.notices(await this.actor(header));
  }

  @Post("notifications/:noticeId/read")
  @HttpCode(200)
  async read(@Headers("authorization") header: string | undefined, @Param("noticeId") id: string) {
    return this.service.readNotice(await this.actor(header), id);
  }

  @Get("rtc-config")
  async rtc(@Headers("authorization") header: string | undefined) {
    await this.actor(header);
    return { iceServers: this.iceServers };
  }

  @Post()
  @ApiBody({ schema: zodToOpenApi(createMeetingSchema) })
  async create(
    @Headers("authorization") header: string | undefined,
    @Body(new ZodValidationPipe(createMeetingSchema)) body: MeetingInput,
  ) {
    return this.service.create(await this.actor(header), body);
  }

  @Post(":id/invitations")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(inviteSchema) })
  async invite(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(inviteSchema)) body: z.infer<typeof inviteSchema>,
  ) {
    return this.service.invite(await this.actor(header), id, body.candidateIds);
  }

  @Post(":id/register")
  async register(@Headers("authorization") header: string | undefined, @Param("id") id: string) {
    return this.service.register(await this.actor(header), id);
  }

  @Post(":id/withdraw")
  @HttpCode(200)
  async withdraw(@Headers("authorization") header: string | undefined, @Param("id") id: string) {
    return this.service.withdraw(await this.actor(header), id);
  }

  @Post(":id/check-in")
  @HttpCode(200)
  async checkIn(@Headers("authorization") header: string | undefined, @Param("id") id: string) {
    return this.service.checkIn(await this.actor(header), id);
  }

  @Post(":id/status")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(statusSchema) })
  async status(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(statusSchema)) body: z.infer<typeof statusSchema>,
  ) {
    return this.service.status(await this.actor(header), id, body.status);
  }

  @Post(":id/registrations/:registrationId/call")
  @HttpCode(200)
  async call(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Param("registrationId") registrationId: string,
  ) {
    return this.service.call(await this.actor(header), id, registrationId);
  }

  @Post(":id/registrations/:registrationId/finish")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(finishSchema) })
  async finish(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Param("registrationId") registrationId: string,
    @Body(new ZodValidationPipe(finishSchema)) body: z.infer<typeof finishSchema>,
  ) {
    return this.service.finish(
      await this.actor(header),
      id,
      registrationId,
      body.decision,
      body.note,
    );
  }

  @Post(":id/registrations/:registrationId/absent")
  @HttpCode(200)
  async absent(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Param("registrationId") registrationId: string,
  ) {
    return this.service.absent(await this.actor(header), id, registrationId);
  }

  @Get(":id/rooms/:registrationId/signals")
  async signals(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Param("registrationId") registrationId: string,
    @Query("after", new ZodValidationPipe(cursorSchema)) after: number,
  ) {
    return this.service.readSignals(await this.actor(header), id, registrationId, after);
  }

  @Post(":id/rooms/:registrationId/signals")
  @HttpCode(200)
  @ApiBody({ schema: zodToOpenApi(signalSchema) })
  async signal(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Param("registrationId") registrationId: string,
    @Body(new ZodValidationPipe(signalSchema)) body: z.infer<typeof signalSchema>,
  ) {
    return this.service.sendSignal(
      await this.actor(header),
      id,
      registrationId,
      body.kind,
      body.payload,
    );
  }
}

@Controller({ path: ["speed-meeting-demo", "recruitment"], version: VERSION_NEUTRAL })
export class SpeedMeetingPageController {
  @Get()
  async page(@Res() response: Response) {
    response.setHeader("Cache-Control", "no-store");
    response
      .type("html")
      .send(
        await readFile(new URL("../../public/speed-meetings/index.html", import.meta.url), "utf8"),
      );
  }
  @Get("app.js")
  async script(@Res() response: Response) {
    response
      .type("application/javascript")
      .send(await readFile(new URL("../../public/speed-meetings/app.js", import.meta.url), "utf8"));
  }
  @Get("style.css")
  async style(@Res() response: Response) {
    response
      .type("text/css")
      .send(
        await readFile(new URL("../../public/speed-meetings/style.css", import.meta.url), "utf8"),
      );
  }
}
