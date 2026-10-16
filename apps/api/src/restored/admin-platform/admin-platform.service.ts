import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { toPage } from "../candidate-jobs/pagination.js";
import { SECTION_LIMITS } from "../candidate-profile/candidate-sections.schemas.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { summarizeResponseTimes } from "../analytics/request-metrics.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import {
  type AdminJobRow,
  AdminPlatformRepository,
  type BannerRow,
  type ContentPageRow,
  type ContentVersionRow,
  type ProposalRow,
  type ReferentialRow,
  type Staff,
} from "./admin-platform.repository.js";
import type {
  AdminJobView,
  AdminReferentialView,
  AnnouncementInput,
  ApproveProposal,
  BannerInput,
  BannerView,
  ContentKind,
  ContentPageView,
  ContentVersionDetailView,
  ContentVersionView,
  ReferentialCreate,
  ReferentialType,
  ReferentialUpdate,
  SettingsInput,
  SettingsView,
  SkillProposalView,
  StatsView,
  UserConsentView,
} from "./admin-platform.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const conflict = (path: string, code: string) =>
  new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, { errors: [{ path, code }] });
const invalid = (errors: ValidationIssue[]) =>
  new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, { errors });
const iso = (value: Date | null) => (value === null ? null : value.toISOString());

/** Contrainte de la base (format du code, synonymes, coordonnées…) → 400 ; doublon de code → 409. */
function databaseError(error: unknown): ProblemException | null {
  const code =
    typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined;
  const constraint =
    typeof error === "object" && error !== null
      ? (error as { constraint?: string }).constraint
      : undefined;
  if (code === "23505") return conflict("code", "already_exists");
  if (code === "23514" || code === "22P02") {
    return invalid([{ path: constraint ?? "", code: "invalid" }]);
  }
  if (code === "23503") return invalid([{ path: constraint ?? "", code: "unknown_reference" }]);
  return null;
}

function referentialView(row: ReferentialRow): AdminReferentialView {
  return {
    id: row.id,
    code: row.code,
    labelFr: row.label_fr,
    labelAr: row.label_ar,
    sortOrder: row.sort_order,
    isActive: row.is_active,
    synonymsFr: row.synonyms_fr,
    synonymsAr: row.synonyms_ar,
    regionId: row.region_id,
    latitude: row.latitude,
    longitude: row.longitude,
    kind: row.kind,
    parentId: row.parent_id,
    status: row.status,
    updatedAt: row.updated_at.toISOString(),
  };
}

function proposalView(row: ProposalRow): SkillProposalView {
  return {
    id: row.id,
    label: row.label,
    status: row.status,
    candidate: { userId: row.user_id, firstName: row.first_name, lastName: row.last_name },
    createdAt: row.created_at.toISOString(),
  };
}

function jobView(row: AdminJobRow): AdminJobView {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    company: {
      id: row.company_id,
      name: row.company_name,
      verificationStatus: row.verification_status,
    },
    publishedAt: iso(row.published_at),
    applications: row.applications,
    removal:
      row.removed_at === null || row.removal_reason === null
        ? null
        : { reason: row.removal_reason, removedAt: row.removed_at.toISOString() },
    createdAt: row.created_at.toISOString(),
  };
}

function versionView(row: ContentVersionRow): ContentVersionView {
  return {
    id: row.id,
    kind: row.kind,
    language: row.language,
    version: row.version,
    title: row.title,
    publishedAt: row.published_at.toISOString(),
    bodySha256: row.body_sha256,
    acceptedCount: row.accepted_count,
  };
}

function pageView(row: ContentPageRow): ContentPageView {
  return {
    kind: row.kind,
    language: row.language,
    title: row.title,
    body: row.body,
    version: row.version,
    published: row.published,
    publishedAt: iso(row.published_at),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function bannerView(row: BannerRow): BannerView {
  return {
    id: row.id,
    audience: row.audience,
    language: row.language,
    title: row.title,
    body: row.body,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    isActive: row.is_active,
  };
}

/**
 * Administration de la plateforme (Lot 10, CDC §10) : statistiques, paramètres, référentiels, compétences proposées,
 * offres, contenus et communications. Chaque changement est journalisé en ajout seulement (§11) ; les décisions de
 * modération (retrait d'une offre, compétence validée ou refusée) dans le journal du Lot 3.K.
 */
@Injectable()
export class AdminPlatformService {
  constructor(
    @Inject(AdminPlatformRepository) private readonly platform: AdminPlatformRepository,
  ) {}

  async stats(): Promise<StatsView> {
    const [base, totals, availability] = await Promise.all([
      this.platform.stats(),
      this.platform.requestTotals(),
      this.platform.availability(),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      ...base,
      technical: { ...base.technical, responseTimes: summarizeResponseTimes(totals), availability },
    };
  }

  // Paramètres.

  async settings(): Promise<SettingsView> {
    return this.platform.settings();
  }

  async updateSettings(staff: Staff, input: SettingsInput): Promise<SettingsView> {
    await this.platform.transaction(async (db) => {
      const before = await this.platform.settings(db);
      await this.platform.updateSettings(db, input);
      await this.platform.audit(db, staff, {
        objectType: "SETTINGS",
        objectId: null,
        action: "UPDATE",
        changes: { before, after: input },
      });
    });
    return this.platform.settings();
  }

  async appConfig(): Promise<{ minVersion: { ios: string | null; android: string | null } }> {
    const row = await this.platform.appConfig();
    return { minVersion: { ios: row.min_version_ios, android: row.min_version_android } };
  }

  // Référentiels.

  async referentials(
    type: ReferentialType,
    query: { q?: string; active?: boolean; limit: number },
  ): Promise<AdminReferentialView[]> {
    return (await this.platform.referentials(type, query)).map(referentialView);
  }

  private checkFields(type: ReferentialType, input: ReferentialUpdate, creating: boolean): void {
    const issues: ValidationIssue[] = [];
    const forbid = (field: keyof ReferentialUpdate, allowed: boolean) => {
      if (input[field] !== undefined && !allowed) issues.push({ path: field, code: "not_allowed" });
    };
    forbid("synonymsFr", type === "occupations" || type === "skills");
    forbid("synonymsAr", type === "occupations" || type === "skills");
    forbid("regionId", type === "cities");
    forbid("latitude", type === "cities");
    forbid("longitude", type === "cities");
    forbid("parentId", type === "occupations" && creating);
    forbid("status", type === "skills");
    if (type === "cities" && creating) {
      for (const field of ["regionId", "latitude", "longitude"] as const) {
        if (input[field] === undefined) issues.push({ path: field, code: "required" });
      }
    }
    if (issues.length > 0) throw invalid(issues);
  }

  async createReferential(
    staff: Staff,
    type: ReferentialType,
    input: ReferentialCreate,
  ): Promise<AdminReferentialView> {
    this.checkFields(type, input, true);
    const row = await this.platform
      .transaction(async (db) => {
        const id = await this.platform.createReferential(db, type, input);
        await this.platform.audit(db, staff, {
          objectType: "REFERENTIAL",
          objectId: id,
          action: "CREATE",
          changes: { type, ...input },
        });
        return this.platform.referential(db, type, id);
      })
      .catch((error: unknown) => {
        throw databaseError(error) ?? error;
      });
    if (row === undefined) throw notFound();
    return referentialView(row);
  }

  /** Modification : le code reste stable ; une valeur n'est jamais supprimée, seulement désactivée. */
  async updateReferential(
    staff: Staff,
    type: ReferentialType,
    id: string,
    input: ReferentialUpdate,
  ): Promise<AdminReferentialView> {
    this.checkFields(type, input, false);
    const row = await this.platform
      .transaction(async (db) => {
        const before = await this.platform.referential(db, type, id);
        if (before === undefined) throw notFound();
        await this.platform.updateReferential(db, type, id, input);
        await this.platform.audit(db, staff, {
          objectType: "REFERENTIAL",
          objectId: id,
          action: "UPDATE",
          changes: { type, before: referentialView(before), after: input },
        });
        return this.platform.referential(db, type, id);
      })
      .catch((error: unknown) => {
        throw databaseError(error) ?? error;
      });
    if (row === undefined) throw notFound();
    return referentialView(row);
  }

  // Compétences proposées (§6.2 « ajout manuel contrôlé »).

  async proposals(query: {
    status: "PENDING" | "APPROVED" | "REJECTED";
    cursor?: { at: string; id: string };
    limit: number;
  }): Promise<Page<SkillProposalView>> {
    return toPage(await this.platform.proposals(query), query.limit, proposalView);
  }

  /**
   * Validation : rattachée à une compétence existante (validée et active) ou créée (libellés FR et AR fournis par
   * l'administration) ; la compétence est ajoutée au profil du candidat (dans la limite du profil) ; candidat notifié.
   */
  async approveProposal(
    staff: Staff,
    id: string,
    input: ApproveProposal,
  ): Promise<SkillProposalView> {
    const row = await this.platform
      .transaction(async (db) => {
        const proposal = await this.platform.lockProposal(db, id);
        if (proposal === undefined) throw notFound();
        if (proposal.status !== "PENDING") throw conflict("status", "invalid_status");
        let skillId: string;
        if ("skillId" in input) {
          if (!(await this.platform.approvedSkill(db, input.skillId))) {
            throw invalid([{ path: "skillId", code: "unknown_or_inactive" }]);
          }
          skillId = input.skillId;
        } else {
          skillId = await this.platform.createReferential(db, "skills", {
            ...input.skill,
            sortOrder: 0,
            isActive: true,
            status: "APPROVED",
          });
          await this.platform.audit(db, staff, {
            objectType: "REFERENTIAL",
            objectId: skillId,
            action: "CREATE",
            changes: { type: "skills", fromProposal: id, ...input.skill },
          });
        }
        await this.platform.setProposalStatus(db, id, "APPROVED");
        const added = await this.platform.addCandidateSkill(
          db,
          proposal.user_id,
          skillId,
          SECTION_LIMITS.skills,
        );
        await this.platform.decision(db, staff, {
          objectType: "SKILL_PROPOSAL",
          objectId: id,
          decision: "APPROVE",
          reason: null,
        });
        await this.platform.notify(db, {
          userIds: [proposal.user_id],
          type: "SKILL_PROPOSAL",
          data: { label: proposal.label, status: "APPROVED", addedToProfile: added },
          push: false,
        });
        return { ...proposal, status: "APPROVED" as const };
      })
      .catch((error: unknown) => {
        throw databaseError(error) ?? error;
      });
    return proposalView(row);
  }

  async rejectProposal(staff: Staff, id: string, reason: string): Promise<SkillProposalView> {
    const row = await this.platform.transaction(async (db) => {
      const proposal = await this.platform.lockProposal(db, id);
      if (proposal === undefined) throw notFound();
      if (proposal.status !== "PENDING") throw conflict("status", "invalid_status");
      await this.platform.setProposalStatus(db, id, "REJECTED");
      await this.platform.decision(db, staff, {
        objectType: "SKILL_PROPOSAL",
        objectId: id,
        decision: "REJECT",
        reason,
      });
      await this.platform.notify(db, {
        userIds: [proposal.user_id],
        type: "SKILL_PROPOSAL",
        data: { label: proposal.label, status: "REJECTED", reason },
        push: false,
      });
      return { ...proposal, status: "REJECTED" as const };
    });
    return proposalView(row);
  }

  // Offres (§10 « gestion des offres »).

  async jobs(query: {
    companyId?: string;
    status?: string;
    q?: string;
    cursor?: { at: string; id: string };
    limit: number;
  }): Promise<Page<AdminJobView>> {
    return toPage(await this.platform.jobs(query), query.limit, jobView);
  }

  async job(id: string): Promise<AdminJobView> {
    const row = await this.platform.job(id);
    if (row === undefined) throw notFound();
    return jobView(row);
  }

  /** Retrait motivé : offre clôturée et jamais republiable ; entreprise notifiée ; décision journalisée. */
  async removeJob(staff: Staff, id: string, reason: string): Promise<AdminJobView> {
    await this.platform.transaction(async (db) => {
      const job = await this.platform.lockJob(db, id);
      if (job === undefined) throw notFound();
      if (job.removed_at !== null || job.status === "DRAFT")
        throw conflict("status", "invalid_status");
      await this.platform.removeJob(db, id, staff, reason);
      await this.platform.decision(db, staff, {
        objectType: "JOB_OFFER",
        objectId: id,
        decision: "REMOVE",
        reason,
      });
      await this.platform.notify(db, {
        userIds: await this.platform.companyMembers(db, job.company_id),
        type: "JOB_OFFER_REMOVED",
        data: { reason },
        jobOfferId: id,
        push: false,
      });
    });
    return this.job(id);
  }

  // Contenus.

  async pages(): Promise<ContentPageView[]> {
    return (await this.platform.pages()).map(pageView);
  }

  async savePage(
    staff: Staff,
    kind: ContentKind,
    language: "fr" | "ar",
    input: { title: string; body: string; published: boolean },
  ): Promise<ContentPageView> {
    await this.platform.transaction(async (db) => {
      const saved = await this.platform.savePage(db, kind, language, input, staff.userId);
      await this.platform.audit(db, staff, {
        objectType: "CONTENT_PAGE",
        objectId: saved.id,
        action: saved.created ? "CREATE" : "UPDATE",
        changes: {
          kind,
          language,
          title: input.title,
          published: input.published,
          publishedVersionId: saved.versionId,
        },
      });
    });
    const row = await this.platform.page(kind, language, false);
    if (row === undefined) throw notFound();
    return pageView(row);
  }

  /** Versions publiées figées (textes acceptés), avec le nombre de consentements qui les désignent. */
  async contentVersions(filter: {
    kind?: ContentKind | undefined;
    language?: "fr" | "ar" | undefined;
  }): Promise<ContentVersionView[]> {
    return (await this.platform.contentVersions(filter)).map(versionView);
  }

  async contentVersion(id: string): Promise<ContentVersionDetailView> {
    const row = await this.platform.contentVersion(id);
    if (row === undefined) throw notFound();
    return { ...versionView(row), body: row.body ?? "" };
  }

  /** Preuve de consentement d'un compte (§11) : quel document, quelle version, quand, quel type. */
  async userConsents(userId: string): Promise<UserConsentView[]> {
    const rows = await this.platform.userConsents(userId);
    if (rows === undefined) throw notFound();
    return rows.map((row) => ({
      consentType: row.consent_type,
      documentVersion: row.document_version,
      documentLanguage: row.document_language,
      acceptedAt: row.accepted_at.toISOString(),
      document:
        row.version_id === null ||
        row.version === null ||
        row.published_at === null ||
        row.body_sha256 === null
          ? null
          : {
              id: row.version_id,
              version: row.version,
              publishedAt: row.published_at.toISOString(),
              bodySha256: row.body_sha256,
            },
    }));
  }

  /** Page publiée, lisible sans session (textes légaux avant l'inscription). */
  async publicPage(kind: ContentKind, language: "fr" | "ar"): Promise<ContentPageView> {
    const row = await this.platform.page(kind, language, true);
    if (row === undefined) throw notFound();
    return pageView(row);
  }

  async banners(): Promise<BannerView[]> {
    return (await this.platform.banners()).map(bannerView);
  }

  async activeBanners(role: string, language: "fr" | "ar"): Promise<BannerView[]> {
    if (role !== "CANDIDATE" && role !== "RECRUITER") return [];
    return (await this.platform.activeBanners(role, language)).map(bannerView);
  }

  async createBanner(staff: Staff, input: BannerInput): Promise<BannerView> {
    const id = await this.platform.transaction(async (db) => {
      const created = await this.platform.createBanner(db, input);
      await this.platform.audit(db, staff, {
        objectType: "BANNER",
        objectId: created,
        action: "CREATE",
        changes: input,
      });
      return created;
    });
    const row = (await this.platform.banners()).find((item) => item.id === id);
    if (row === undefined) throw notFound();
    return bannerView(row);
  }

  async updateBanner(staff: Staff, id: string, input: BannerInput): Promise<BannerView> {
    await this.platform.transaction(async (db) => {
      if (!(await this.platform.updateBanner(db, id, input))) throw notFound();
      await this.platform.audit(db, staff, {
        objectType: "BANNER",
        objectId: id,
        action: "UPDATE",
        changes: input,
      });
    });
    const row = (await this.platform.banners()).find((item) => item.id === id);
    if (row === undefined) throw notFound();
    return bannerView(row);
  }

  /** Communication de l'administration : notification dans l'application à chaque compte actif visé. */
  async announce(staff: Staff, input: AnnouncementInput): Promise<{ recipients: number }> {
    const recipients = await this.platform.transaction(async (db) => {
      const users = await this.platform.audience(db, input.audience);
      const sent = await this.platform.notify(db, {
        userIds: users,
        type: "ANNOUNCEMENT",
        data: { title: input.title, body: input.body },
        push: input.push,
      });
      await this.platform.audit(db, staff, {
        objectType: "ANNOUNCEMENT",
        objectId: null,
        action: "SEND",
        changes: { ...input, recipients: sent },
      });
      return sent;
    });
    return { recipients };
  }
}
