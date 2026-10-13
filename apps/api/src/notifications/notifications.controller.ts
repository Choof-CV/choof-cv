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
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { CurrentSession, SessionGuard } from "../auth/session.guard.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  deviceInputSchema,
  deviceRemovalSchema,
  notificationSchema,
  type NotificationView,
  notificationsQuerySchema,
  unreadSchema,
  type UnreadView,
} from "./notifications.schemas.js";
import { NotificationsService } from "./notifications.service.js";

const NO_STORE = "private, no-store";
const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string) =>
  ApiResponse({ status: HttpStatus.OK, description, schema: zodToOpenApi(schema) });

/** Notifications dans l'application du compte connecté (candidat ou recruteur, CDC §9.2). */
@ApiTags("notifications")
@Controller("notifications")
@UseGuards(SessionGuard)
@ApiBearerAuth()
@problem(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED : session absente, invalide, expirée ou révoquée")
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly service: NotificationsService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(notificationSchema), "Notifications, de la plus récente à la plus ancienne")
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED : paramètre invalide ou inconnu, curseur illisible",
  )
  async list(
    @CurrentSession() session: AuthenticatedSession,
    @Query(new ZodValidationPipe(notificationsQuerySchema))
    query: z.output<typeof notificationsQuerySchema>,
  ): Promise<{ items: NotificationView[]; nextCursor: string | null }> {
    return this.service.list(session, query);
  }

  @Get("unread-count")
  @Header("Cache-Control", NO_STORE)
  @ok(unreadSchema, "Nombre de notifications non lues, dont nouveaux messages")
  async unread(@CurrentSession() session: AuthenticatedSession): Promise<UnreadView> {
    return this.service.unread(session);
  }

  @Post("read-all")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Toutes les notifications sont lues" })
  async readAll(@CurrentSession() session: AuthenticatedSession): Promise<void> {
    await this.service.markAllRead(session);
  }

  @Post(":id/read")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ notification: notificationSchema }), "Notification lue (idempotent)")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : notification absente ou d'un autre compte")
  async read(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ notification: NotificationView }> {
    return { notification: await this.service.markRead(session, id) };
  }
}

/**
 * Appareils pour les notifications push (§9.2) : jeton natif de l'appareil, lié à la session. Déconnexion : la
 * session révoquée ne reçoit plus de push ; l'application peut aussi retirer son jeton explicitement.
 */
@ApiTags("notifications")
@Controller("devices")
@UseGuards(SessionGuard)
@ApiBearerAuth()
@problem(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED : session absente, invalide, expirée ou révoquée")
export class DevicesController {
  constructor(@Inject(NotificationsService) private readonly service: NotificationsService) {}

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBody({ schema: zodToOpenApi(deviceInputSchema) })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: "Appareil enregistré pour cette session",
  })
  @problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED : plateforme ou jeton invalide")
  async register(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(deviceInputSchema)) body: z.output<typeof deviceInputSchema>,
  ): Promise<void> {
    await this.service.registerDevice(session, body);
  }

  @Post("unregister")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBody({ schema: zodToOpenApi(deviceRemovalSchema) })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Appareil retiré (idempotent)" })
  async unregister(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(deviceRemovalSchema)) body: z.output<typeof deviceRemovalSchema>,
  ): Promise<void> {
    await this.service.removeDevice(session, body.token);
  }
}
