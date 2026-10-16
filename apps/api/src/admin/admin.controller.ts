import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { CurrentSession } from "../auth/session.guard.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  adminCompanyDetailSchema,
  type AdminCompanyDetailView,
  adminCompanySchema,
  type AdminCompanyView,
  adminReportDetailSchema,
  type AdminReportDetailView,
  adminReportSchema,
  type AdminReportView,
  adminUserDetailSchema,
  type AdminUserDetailView,
  adminUserSchema,
  type AdminUserView,
  adminVideoDetailSchema,
  type AdminVideoDetailView,
  adminVideoSchema,
  type AdminVideoView,
  companiesQuerySchema,
  optionalReasonSchema,
  reasonInputSchema,
  reportsQuerySchema,
  resolveInputSchema,
  usersQuerySchema,
  videosQuerySchema,
} from "./admin.schemas.js";
import { AdminService, staffOf } from "./admin.service.js";

/** Réponses de l'administration : jamais de cache partagé ni conservé. */
const NO_STORE = "private, no-store";
type Page<T> = { items: T[]; nextCursor: string | null };

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string) =>
  ApiResponse({ status: HttpStatus.OK, description, schema: zodToOpenApi(schema) });
const reasonBody = ApiBody({ schema: zodToOpenApi(reasonInputSchema) });
const optionalBody = ApiBody({ schema: zodToOpenApi(optionalReasonSchema) });
const invalid = problem(
  HttpStatus.BAD_REQUEST,
  "VALIDATION_FAILED : motif absent ou champ inconnu",
);
const missing = problem(HttpStatus.NOT_FOUND, "NOT_FOUND : objet inconnu");

/** Comptes (CDC §10 « Utilisateurs ») : administrateurs seulement. */
@ApiTags("admin")
@Controller("admin/users")
@StaffOnly("ADMIN")
export class AdminUsersController {
  constructor(@Inject(AdminService) private readonly service: AdminService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(
    pageSchema(adminUserSchema),
    "Comptes, du plus récent au plus ancien ; recherche q, rôle, statut",
  )
  async list(
    @Query(new ZodValidationPipe(usersQuerySchema)) query: z.output<typeof usersQuerySchema>,
  ): Promise<Page<AdminUserView>> {
    return this.service.users(query);
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ user: adminUserDetailSchema }), "Dossier administratif : activité et historique")
  @missing
  async get(@Param("id", ParseUUIDPipe) id: string): Promise<{ user: AdminUserDetailView }> {
    return { user: await this.service.user(id) };
  }

  @Post(":id/suspend")
  @HttpCode(HttpStatus.OK)
  @reasonBody
  @ok(
    z.object({ user: adminUserDetailSchema }),
    "Compte suspendu : sessions révoquées, connexion refusée",
  )
  @invalid
  @missing
  @problem(
    HttpStatus.CONFLICT,
    "CONFLICT : soi-même (self), compte administrateur, compte non actif",
  )
  async suspend(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reasonInputSchema)) body: z.output<typeof reasonInputSchema>,
  ): Promise<{ user: AdminUserDetailView }> {
    return { user: await this.service.suspend(staffOf(session), id, body.reason) };
  }

  @Post(":id/reactivate")
  @HttpCode(HttpStatus.OK)
  @optionalBody
  @ok(z.object({ user: adminUserDetailSchema }), "Compte réactivé")
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : compte non suspendu (invalid_status)")
  async reactivate(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(optionalReasonSchema)) body: z.output<typeof optionalReasonSchema>,
  ): Promise<{ user: AdminUserDetailView }> {
    return { user: await this.service.reinstate(staffOf(session), id, body.reason) };
  }
}

/** Entreprises (CDC §7.1, §10 « Entreprises ») : administrateurs seulement. */
@ApiTags("admin")
@Controller("admin/companies")
@StaffOnly("ADMIN")
export class AdminCompaniesController {
  constructor(@Inject(AdminService) private readonly service: AdminService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(adminCompanySchema), "Entreprises ; à vérifier : verificationStatus=PENDING")
  async list(
    @Query(new ZodValidationPipe(companiesQuerySchema))
    query: z.output<typeof companiesQuerySchema>,
  ): Promise<Page<AdminCompanyView>> {
    return this.service.companies(query);
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ company: adminCompanyDetailSchema }), "Dossier de vérification et historique")
  @missing
  async get(@Param("id", ParseUUIDPipe) id: string): Promise<{ company: AdminCompanyDetailView }> {
    return { company: await this.service.company(id) };
  }

  @Post(":id/verify")
  @HttpCode(HttpStatus.OK)
  @optionalBody
  @ok(
    z.object({ company: adminCompanyDetailSchema }),
    "Entreprise vérifiée (publication sans plafond)",
  )
  @missing
  async verify(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(optionalReasonSchema)) body: z.output<typeof optionalReasonSchema>,
  ): Promise<{ company: AdminCompanyDetailView }> {
    return {
      company: await this.service.decideCompany(staffOf(session), id, "VERIFIED", body.reason),
    };
  }

  @Post(":id/reject")
  @HttpCode(HttpStatus.OK)
  @reasonBody
  @ok(
    z.object({ company: adminCompanyDetailSchema }),
    "Vérification refusée : actions sortantes bloquées",
  )
  @invalid
  @missing
  async reject(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reasonInputSchema)) body: z.output<typeof reasonInputSchema>,
  ): Promise<{ company: AdminCompanyDetailView }> {
    return {
      company: await this.service.decideCompany(staffOf(session), id, "REJECTED", body.reason),
    };
  }

  @Post(":id/restrict")
  @HttpCode(HttpStatus.OK)
  @reasonBody
  @ok(
    z.object({ company: adminCompanyDetailSchema }),
    "Entreprise restreinte : actions sortantes bloquées",
  )
  @invalid
  @missing
  async restrict(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reasonInputSchema)) body: z.output<typeof reasonInputSchema>,
  ): Promise<{ company: AdminCompanyDetailView }> {
    return {
      company: await this.service.decideCompany(staffOf(session), id, "RESTRICTED", body.reason),
    };
  }
}

/** Signalements (CDC §10 « Signalements ») : administrateurs et modérateurs. */
@ApiTags("admin")
@Controller("admin/reports")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminReportsController {
  constructor(@Inject(AdminService) private readonly service: AdminService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(adminReportSchema), "Signalements (à traiter par défaut) ; filtres objet, urgence")
  async list(
    @Query(new ZodValidationPipe(reportsQuerySchema)) query: z.output<typeof reportsQuerySchema>,
  ): Promise<Page<AdminReportView>> {
    return this.service.reports(query);
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(
    z.object({ report: adminReportDetailSchema }),
    "Signalement : preuve figée, personnes concernées, historique",
  )
  @missing
  async get(@Param("id", ParseUUIDPipe) id: string): Promise<{ report: AdminReportDetailView }> {
    return { report: await this.service.report(id) };
  }

  @Post(":id/review")
  @HttpCode(HttpStatus.OK)
  @ok(z.object({ report: adminReportDetailSchema }), "Pris en charge (IN_REVIEW)")
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : déjà traité (already_handled)")
  async review(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<{ report: AdminReportDetailView }> {
    return { report: await this.service.reviewReport(staffOf(session), id) };
  }

  @Post(":id/resolve")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(resolveInputSchema) })
  @ok(
    z.object({ report: adminReportDetailSchema }),
    "Résolu (mesure prise ou non) ; auteur notifié",
  )
  @invalid
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : déjà traité (already_handled)")
  async resolve(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(resolveInputSchema)) body: z.output<typeof resolveInputSchema>,
  ): Promise<{ report: AdminReportDetailView }> {
    return {
      report: await this.service.closeReport(staffOf(session), id, {
        status: "RESOLVED",
        decision: body.decision,
        reason: body.reason,
      }),
    };
  }

  @Post(":id/dismiss")
  @HttpCode(HttpStatus.OK)
  @reasonBody
  @ok(z.object({ report: adminReportDetailSchema }), "Classé sans suite ; auteur notifié")
  @invalid
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : déjà traité (already_handled)")
  async dismiss(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reasonInputSchema)) body: z.output<typeof reasonInputSchema>,
  ): Promise<{ report: AdminReportDetailView }> {
    return {
      report: await this.service.closeReport(staffOf(session), id, {
        status: "DISMISSED",
        decision: "NO_ACTION",
        reason: body.reason,
      }),
    };
  }
}

/** Modération des CV vidéo après publication (CDC §10 « Vidéos », A7) : administrateurs et modérateurs. */
@ApiTags("admin")
@Controller("admin/video-cvs")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminVideoCvsController {
  constructor(@Inject(AdminService) private readonly service: AdminService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(
    pageSchema(adminVideoSchema),
    "File de modération (par défaut) : nouvelles publications, vidéos signalées",
  )
  async list(
    @Query(new ZodValidationPipe(videosQuerySchema)) query: z.output<typeof videosQuerySchema>,
  ): Promise<Page<AdminVideoView>> {
    return this.service.videos(query);
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ videoCv: adminVideoDetailSchema }), "CV vidéo : signalements et historique")
  @missing
  async get(@Param("id", ParseUUIDPipe) id: string): Promise<{ videoCv: AdminVideoDetailView }> {
    return { videoCv: await this.service.video(id) };
  }

  @Get(":id/video")
  @Header("Cache-Control", NO_STORE)
  @Header("Accept-Ranges", "bytes")
  @ApiResponse({ status: HttpStatus.OK, description: "Vidéo entière" })
  @ApiResponse({ status: HttpStatus.PARTIAL_CONTENT, description: "Plage d'octets (Range)" })
  @missing
  async video(
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const content = await this.service.videoContent(id, range);
    if (content.range !== null) {
      response.status(HttpStatus.PARTIAL_CONTENT);
      response.setHeader(
        "Content-Range",
        `bytes ${String(content.range.start)}-${String(content.range.end)}/${String(content.size)}`,
      );
    }
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  @Get(":id/thumbnail")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({ status: HttpStatus.OK, description: "Miniature" })
  @missing
  async thumbnail(@Param("id", ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const content = await this.service.thumbnail(id);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  @Post(":id/approve")
  @HttpCode(HttpStatus.OK)
  @optionalBody
  @ok(z.object({ videoCv: adminVideoDetailSchema }), "Validée : sort de la file")
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : vidéo non publiée (invalid_status)")
  async approve(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(optionalReasonSchema)) body: z.output<typeof optionalReasonSchema>,
  ): Promise<{ videoCv: AdminVideoDetailView }> {
    return { videoCv: await this.service.approveVideo(staffOf(session), id, body.reason) };
  }

  @Post(":id/public-listing/remove")
  @HttpCode(HttpStatus.OK)
  @reasonBody
  @ok(
    z.object({ videoCv: adminVideoDetailSchema }),
    "Retirée du fil public (reste visible des recruteurs) ; candidat notifié",
  )
  @invalid
  @missing
  async removeFromPublicFeed(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reasonInputSchema)) body: z.output<typeof reasonInputSchema>,
  ): Promise<{ videoCv: AdminVideoDetailView }> {
    return { videoCv: await this.service.removeFromPublicFeed(staffOf(session), id, body.reason) };
  }

  @Post(":id/public-listing/restore")
  @HttpCode(HttpStatus.OK)
  @optionalBody
  @ok(
    z.object({ videoCv: adminVideoDetailSchema }),
    "Retrait levé : le candidat peut de nouveau choisir le partage public",
  )
  @missing
  async restorePublicFeed(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(optionalReasonSchema)) body: z.output<typeof optionalReasonSchema>,
  ): Promise<{ videoCv: AdminVideoDetailView }> {
    return { videoCv: await this.service.restorePublicFeed(staffOf(session), id, body.reason) };
  }

  @Post(":id/refuse")
  @HttpCode(HttpStatus.OK)
  @reasonBody
  @ok(
    z.object({ videoCv: adminVideoDetailSchema }),
    "Refusée et retirée du fil (jamais supprimée) ; candidat notifié",
  )
  @invalid
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : vidéo non publiée (invalid_status)")
  async refuse(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reasonInputSchema)) body: z.output<typeof reasonInputSchema>,
  ): Promise<{ videoCv: AdminVideoDetailView }> {
    return { videoCv: await this.service.refuseVideo(staffOf(session), id, body.reason) };
  }
}
