import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { z } from "zod";
import { digest } from "./crypto.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { IdentityService } from "./service.js";
import {
  MobileService,
  mobileCompanySchema,
  referenceKinds,
  referenceQuerySchema,
  notificationQuerySchema,
} from "./mobile-service.js";

@Controller()
export class MobileController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(MobileService) private readonly mobile: MobileService,
  ) {}
  @Get("recruiter/company")
  async company(@Headers("authorization") header?: string) {
    return this.mobile.company(await this.identity.authenticate(header));
  }
  @Post("recruiter/company")
  async create(
    @Headers("authorization") header: string | undefined,
    @Body(new ZodValidationPipe(mobileCompanySchema)) body: z.infer<typeof mobileCompanySchema>,
  ) {
    return this.mobile.saveCompany(await this.identity.authenticate(header), body, true);
  }
  @Put("recruiter/company")
  async update(
    @Headers("authorization") header: string | undefined,
    @Body(new ZodValidationPipe(mobileCompanySchema)) body: z.infer<typeof mobileCompanySchema>,
  ) {
    return this.mobile.saveCompany(await this.identity.authenticate(header), body, false);
  }
  @Put("recruiter/company/logo")
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 } }),
  )
  async uploadLogo(
    @Headers("authorization") header: string | undefined,
    @UploadedFile() file: { buffer: Buffer; mimetype: string; originalname: string } | undefined,
  ) {
    return this.mobile.uploadLogo(await this.identity.authenticate(header), file);
  }
  @Get("recruiter/company/logo")
  async logo(@Headers("authorization") header: string | undefined, @Res() response: Response) {
    const image = await this.mobile.logo(await this.identity.authenticate(header));
    response.setHeader("Cache-Control", "private, no-store");
    response.type(image.mime).send(image.bytes);
  }
  @Delete("recruiter/company/logo")
  @HttpCode(204)
  async removeLogo(@Headers("authorization") header: string | undefined) {
    await this.mobile.removeLogo(await this.identity.authenticate(header));
  }
  @Get("referentials/:kind")
  async references(
    @Headers("authorization") header: string | undefined,
    @Param(
      "kind",
      new ZodValidationPipe(
        z.enum(
          Object.keys(referenceKinds) as [
            keyof typeof referenceKinds,
            ...(keyof typeof referenceKinds)[],
          ],
        ),
      ),
    )
    kind: keyof typeof referenceKinds,
    @Query(new ZodValidationPipe(referenceQuerySchema)) query: z.infer<typeof referenceQuerySchema>,
  ) {
    await this.identity.authenticate(header);
    return this.mobile.references(kind, query);
  }
  @Get("notifications/unread-count")
  async unread(@Headers("authorization") header?: string) {
    return this.mobile.unread(await this.identity.authenticate(header));
  }
  @Get("notifications")
  async notifications(
    @Headers("authorization") header: string | undefined,
    @Query(new ZodValidationPipe(notificationQuerySchema))
    query: z.infer<typeof notificationQuerySchema>,
  ) {
    return this.mobile.notifications(await this.identity.authenticate(header), query);
  }
  @Post("notifications/read-all")
  @HttpCode(204)
  async readAll(@Headers("authorization") header?: string) {
    await this.mobile.readAll(await this.identity.authenticate(header));
  }
  @Post("notifications/:id/read")
  @HttpCode(200)
  async read(
    @Headers("authorization") header: string | undefined,
    @Param("id", new ZodValidationPipe(z.uuid())) id: string,
  ) {
    return this.mobile.readNotification(await this.identity.authenticate(header), id);
  }
  @Post("devices")
  @HttpCode(204)
  async registerDevice(
    @Headers("authorization") header: string | undefined,
    @Body(
      new ZodValidationPipe(
        z.strictObject({ platform: z.enum(["IOS", "ANDROID"]), token: z.string().min(1).max(500) }),
      ),
    )
    body: { platform: "IOS" | "ANDROID"; token: string },
  ) {
    await this.mobile.device(
      await this.identity.authenticate(header),
      body.token,
      body.platform,
      digest(header?.slice(7) ?? ""),
    );
  }
  @Post("devices/unregister")
  @HttpCode(204)
  async unregisterDevice(
    @Headers("authorization") header: string | undefined,
    @Body(new ZodValidationPipe(z.strictObject({ token: z.string().min(1).max(500) })))
    body: { token: string },
  ) {
    await this.mobile.device(await this.identity.authenticate(header), body.token);
  }
  @Get("account/preferences")
  async preferences(@Headers("authorization") header?: string) {
    return this.mobile.preferences(await this.identity.authenticate(header));
  }
  @Put("account/preferences")
  async setPreferences(
    @Headers("authorization") header: string | undefined,
    @Body(
      new ZodValidationPipe(
        z.strictObject({
          language: z.enum(["fr", "ar"]).nullable(),
          push: z.strictObject({
            messages: z.boolean(),
            invitations: z.boolean(),
            speedMeetings: z.boolean(),
          }),
        }),
      ),
    )
    body: {
      language: "fr" | "ar" | null;
      push: { messages: boolean; invitations: boolean; speedMeetings: boolean };
    },
  ) {
    return this.mobile.setPreferences(await this.identity.authenticate(header), body);
  }
}
