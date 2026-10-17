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
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { CurrentSession, SessionGuard } from "../auth/session.guard.js";
import { StaffOnly } from "../auth/staff-only.decorator.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import {
  adminJobSchema,
  adminJobsQuerySchema,
  type AdminJobView,
  adminReferentialSchema,
  type AdminReferentialView,
  announcementInputSchema,
  appConfigSchema,
  approveProposalSchema,
  bannerInputSchema,
  bannerSchema,
  bannersQuerySchema,
  type BannerView,
  CONTENT_KINDS,
  CONTENT_LANGUAGES,
  contentPageInputSchema,
  contentPageSchema,
  type ContentPageView,
  contentVersionDetailSchema,
  type ContentVersionDetailView,
  contentVersionSchema,
  contentVersionsQuerySchema,
  type ContentVersionView,
  userConsentSchema,
  type UserConsentView,
  publicPageQuerySchema,
  REFERENTIAL_TYPES,
  referentialCreateSchema,
  referentialImportReportSchema,
  type ReferentialImportReport,
  referentialImportSchema,
  referentialsQuerySchema,
  referentialUpdateSchema,
  rejectProposalSchema,
  removeJobSchema,
  settingsInputSchema,
  settingsSchema,
  type SettingsView,
  skillProposalSchema,
  skillProposalsQuerySchema,
  type SkillProposalView,
  statsSchema,
  type StatsView,
} from "./admin-platform.schemas.js";
import { AdminPlatformService } from "./admin-platform.service.js";

const NO_STORE = "private, no-store";
type Page<T> = { items: T[]; nextCursor: string | null };
const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string, status: number = HttpStatus.OK) =>
  ApiResponse({ status, description, schema: zodToOpenApi(schema) });
const invalid = problem(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED");
const missing = problem(HttpStatus.NOT_FOUND, "NOT_FOUND");
const typeParam = new ZodValidationPipe(z.enum(REFERENTIAL_TYPES));
const kindParam = new ZodValidationPipe(z.enum(CONTENT_KINDS));
const languageParam = new ZodValidationPipe(z.enum(CONTENT_LANGUAGES));

/** Statistiques (§10, §14) : administration et modération. */
@ApiTags("admin")
@Controller("admin/stats")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminStatsController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(
    statsSchema,
    "Comptes, activation, vidéos, offres, candidatures, recrutement, engagement, modération",
  )
  async stats(): Promise<StatsView> {
    return this.platform.stats();
  }
}

/** Paramètres (§10 « durée vidéo, limites, versions minimales » ; pondérations : `/v1/admin/matching`). ADMIN. */
@ApiTags("admin")
@Controller("admin/settings")
@StaffOnly("ADMIN")
export class AdminSettingsController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(settingsSchema, "Paramètres en vigueur")
  async get(): Promise<SettingsView> {
    return this.platform.settings();
  }

  @Put()
  @ApiBody({ schema: zodToOpenApi(settingsInputSchema) })
  @ok(settingsSchema, "Paramètres enregistrés (journalisés)")
  @invalid
  async update(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(settingsInputSchema)) input: z.output<typeof settingsInputSchema>,
  ): Promise<SettingsView> {
    return this.platform.updateSettings(staffOf(session), input);
  }
}

/** Référentiels (§10) : lecture complète (inactifs compris), création, modification, désactivation. ADMIN. */
@ApiTags("admin")
@Controller("admin/referentials")
@StaffOnly("ADMIN")
export class AdminReferentialsController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get(":type")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ items: z.array(adminReferentialSchema) }), "Valeurs du référentiel")
  @invalid
  async list(
    @Param("type", typeParam) type: (typeof REFERENTIAL_TYPES)[number],
    @Query(new ZodValidationPipe(referentialsQuerySchema))
    query: z.output<typeof referentialsQuerySchema>,
  ): Promise<{ items: AdminReferentialView[] }> {
    return { items: await this.platform.referentials(type, query) };
  }

  @Post(":type")
  @ApiBody({ schema: zodToOpenApi(referentialCreateSchema) })
  @ok(z.object({ item: adminReferentialSchema }), "Valeur créée", HttpStatus.CREATED)
  @invalid
  @problem(HttpStatus.CONFLICT, "CONFLICT : code.already_exists")
  async create(
    @CurrentSession() session: AuthenticatedSession,
    @Param("type", typeParam) type: (typeof REFERENTIAL_TYPES)[number],
    @Body(new ZodValidationPipe(referentialCreateSchema))
    input: z.output<typeof referentialCreateSchema>,
  ): Promise<{ item: AdminReferentialView }> {
    return { item: await this.platform.createReferential(staffOf(session), type, input) };
  }

  /** Import d'un fichier (création ou mise à jour par code) : vérification seule par défaut, tout ou rien. */
  @Post(":type/import")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(referentialImportSchema) })
  @ok(referentialImportReportSchema, "Bilan : créées, modifiées, inchangées, erreurs par ligne")
  @invalid
  async import(
    @CurrentSession() session: AuthenticatedSession,
    @Param("type", typeParam) type: (typeof REFERENTIAL_TYPES)[number],
    @Body(new ZodValidationPipe(referentialImportSchema))
    input: z.output<typeof referentialImportSchema>,
  ): Promise<ReferentialImportReport> {
    return this.platform.importReferentials(staffOf(session), type, input);
  }

  @Put(":type/:id")
  @ApiBody({ schema: zodToOpenApi(referentialUpdateSchema) })
  @ok(z.object({ item: adminReferentialSchema }), "Valeur modifiée (code inchangé)")
  @invalid
  @missing
  async update(
    @CurrentSession() session: AuthenticatedSession,
    @Param("type", typeParam) type: (typeof REFERENTIAL_TYPES)[number],
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(referentialUpdateSchema))
    input: z.output<typeof referentialUpdateSchema>,
  ): Promise<{ item: AdminReferentialView }> {
    return { item: await this.platform.updateReferential(staffOf(session), type, id, input) };
  }
}

/** Compétences proposées par les candidats (§6.2 « ajout manuel contrôlé »). ADMIN et MODERATOR. */
@ApiTags("admin")
@Controller("admin/skill-proposals")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminSkillProposalsController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(skillProposalSchema), "Propositions, les plus récentes d'abord")
  @invalid
  async list(
    @Query(new ZodValidationPipe(skillProposalsQuerySchema))
    query: z.output<typeof skillProposalsQuerySchema>,
  ): Promise<Page<SkillProposalView>> {
    return this.platform.proposals(query);
  }

  @Post(":id/approve")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(approveProposalSchema) })
  @ok(
    z.object({ proposal: skillProposalSchema }),
    "Validée : compétence rattachée ou créée, ajoutée au profil",
  )
  @invalid
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : status.invalid_status ; code.already_exists")
  async approve(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(approveProposalSchema))
    input: z.output<typeof approveProposalSchema>,
  ): Promise<{ proposal: SkillProposalView }> {
    return { proposal: await this.platform.approveProposal(staffOf(session), id, input) };
  }

  @Post(":id/reject")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(rejectProposalSchema) })
  @ok(z.object({ proposal: skillProposalSchema }), "Refusée (motif communiqué au candidat)")
  @invalid
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : status.invalid_status")
  async reject(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rejectProposalSchema)) input: z.output<typeof rejectProposalSchema>,
  ): Promise<{ proposal: SkillProposalView }> {
    return { proposal: await this.platform.rejectProposal(staffOf(session), id, input.reason) };
  }
}

/** Offres (§10 « Entreprises : … gestion des offres ») : consultation et retrait motivé. ADMIN et MODERATOR. */
@ApiTags("admin")
@Controller("admin/jobs")
@StaffOnly("ADMIN", "MODERATOR")
export class AdminJobsController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(adminJobSchema), "Offres de toutes les entreprises, les plus récentes d'abord")
  @invalid
  async list(
    @Query(new ZodValidationPipe(adminJobsQuerySchema))
    query: z.output<typeof adminJobsQuerySchema>,
  ): Promise<Page<AdminJobView>> {
    return this.platform.jobs(query);
  }

  @Get(":id")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ job: adminJobSchema }), "Offre")
  @missing
  async get(@Param("id", ParseUUIDPipe) id: string): Promise<{ job: AdminJobView }> {
    return { job: await this.platform.job(id) };
  }

  @Post(":id/remove")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(removeJobSchema) })
  @ok(
    z.object({ job: adminJobSchema }),
    "Offre retirée : clôturée, non republiable, entreprise notifiée",
  )
  @invalid
  @missing
  @problem(HttpStatus.CONFLICT, "CONFLICT : status.invalid_status (brouillon ou déjà retirée)")
  async remove(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(removeJobSchema)) input: z.output<typeof removeJobSchema>,
  ): Promise<{ job: AdminJobView }> {
    return { job: await this.platform.removeJob(staffOf(session), id, input.reason) };
  }
}

/** Contenus (§10 « FAQ, règles, aide, textes légaux, bannières et notifications »). ADMIN. */
@ApiTags("admin")
@Controller("admin/content")
@StaffOnly("ADMIN")
export class AdminContentController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get("pages")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ items: z.array(contentPageSchema) }), "Pages (brouillons compris)")
  async pages(): Promise<{ items: ContentPageView[] }> {
    return { items: await this.platform.pages() };
  }

  @Put("pages/:kind/:language")
  @ApiBody({ schema: zodToOpenApi(contentPageInputSchema) })
  @ok(z.object({ page: contentPageSchema }), "Page enregistrée (nouvelle version)")
  @invalid
  async savePage(
    @CurrentSession() session: AuthenticatedSession,
    @Param("kind", kindParam) kind: (typeof CONTENT_KINDS)[number],
    @Param("language", languageParam) language: (typeof CONTENT_LANGUAGES)[number],
    @Body(new ZodValidationPipe(contentPageInputSchema))
    input: z.output<typeof contentPageInputSchema>,
  ): Promise<{ page: ContentPageView }> {
    return { page: await this.platform.savePage(staffOf(session), kind, language, input) };
  }

  @Get("versions")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ items: z.array(contentVersionSchema) }), "Versions publiées figées (Lot 10.B)")
  @invalid
  async versions(
    @Query(new ZodValidationPipe(contentVersionsQuerySchema))
    query: z.output<typeof contentVersionsQuerySchema>,
  ): Promise<{ items: ContentVersionView[] }> {
    return { items: await this.platform.contentVersions(query) };
  }

  @Get("versions/:id")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ version: contentVersionDetailSchema }), "Texte exact d'une version publiée")
  @missing
  async version(
    @Param("id", new ParseUUIDPipe()) id: string,
  ): Promise<{ version: ContentVersionDetailView }> {
    return { version: await this.platform.contentVersion(id) };
  }

  @Get("consents/:userId")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ items: z.array(userConsentSchema) }), "Preuve de consentement d'un compte (§11)")
  @missing
  async consents(
    @Param("userId", new ParseUUIDPipe()) userId: string,
  ): Promise<{ items: UserConsentView[] }> {
    return { items: await this.platform.userConsents(userId) };
  }

  @Get("banners")
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ items: z.array(bannerSchema) }), "Bannières")
  async banners(): Promise<{ items: BannerView[] }> {
    return { items: await this.platform.banners() };
  }

  @Post("banners")
  @ApiBody({ schema: zodToOpenApi(bannerInputSchema) })
  @ok(z.object({ banner: bannerSchema }), "Bannière créée", HttpStatus.CREATED)
  @invalid
  async createBanner(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(bannerInputSchema)) input: z.output<typeof bannerInputSchema>,
  ): Promise<{ banner: BannerView }> {
    return { banner: await this.platform.createBanner(staffOf(session), input) };
  }

  @Put("banners/:id")
  @ApiBody({ schema: zodToOpenApi(bannerInputSchema) })
  @ok(z.object({ banner: bannerSchema }), "Bannière modifiée")
  @invalid
  @missing
  async updateBanner(
    @CurrentSession() session: AuthenticatedSession,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(bannerInputSchema)) input: z.output<typeof bannerInputSchema>,
  ): Promise<{ banner: BannerView }> {
    return { banner: await this.platform.updateBanner(staffOf(session), id, input) };
  }

  @Post("announcements")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(announcementInputSchema) })
  @ok(
    z.object({ recipients: z.int() }),
    "Communication envoyée aux comptes actifs visés (journalisée)",
  )
  @invalid
  async announce(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(announcementInputSchema))
    input: z.output<typeof announcementInputSchema>,
  ): Promise<{ recipients: number }> {
    return this.platform.announce(staffOf(session), input);
  }
}

/**
 * Contenus publics (`/v1/content`) : pages publiées (sans session : textes légaux lisibles avant l'inscription) ;
 * configuration de l'application (versions minimales).
 */
@ApiTags("content")
@Controller()
export class PublicContentController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get("content/pages/:kind")
  @Header("Cache-Control", "public, max-age=300")
  @ok(z.object({ page: contentPageSchema }), "Page publiée")
  @missing
  @invalid
  async page(
    @Param("kind", kindParam) kind: (typeof CONTENT_KINDS)[number],
    @Query(new ZodValidationPipe(publicPageQuerySchema))
    query: z.output<typeof publicPageQuerySchema>,
  ): Promise<{ page: ContentPageView }> {
    return { page: await this.platform.publicPage(kind, query.language) };
  }

  @Get("app/config")
  @Header("Cache-Control", "public, max-age=300")
  @ok(appConfigSchema, "Versions minimales des applications (null : aucune)")
  async config(): Promise<z.infer<typeof appConfigSchema>> {
    return this.platform.appConfig();
  }
}

/** Bannières en cours pour le compte de la session (public visé, langue). */
@ApiTags("content")
@Controller("content/banners")
@UseGuards(SessionGuard)
@ApiBearerAuth()
@problem(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED")
export class BannersController {
  constructor(@Inject(AdminPlatformService) private readonly platform: AdminPlatformService) {}

  @Get()
  @Header("Cache-Control", NO_STORE)
  @ok(z.object({ items: z.array(bannerSchema) }), "Bannières en cours (5 au plus)")
  @invalid
  async banners(
    @CurrentSession() session: AuthenticatedSession,
    @Query(new ZodValidationPipe(bannersQuerySchema)) query: z.output<typeof bannersQuerySchema>,
  ): Promise<{ items: BannerView[] }> {
    return { items: await this.platform.activeBanners(session.user.role, query.language) };
  }
}
