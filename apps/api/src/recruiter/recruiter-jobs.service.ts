import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { APPLICATION_STATUSES } from "../candidate-jobs/candidate-jobs.schemas.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CompanyRepository, type Queryable } from "./company.repository.js";
import { CompanyService } from "./company.service.js";
import { type RecruiterJobRow, RecruiterJobsRepository } from "./recruiter-jobs.repository.js";
import type {
  JobOfferInput,
  JobOfferStatus,
  RecruiterJobsQuery,
  RecruiterJobView,
} from "./recruiter-jobs.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };
type Transition = "publish" | "pause" | "resume" | "close" | "archive";

/**
 * Transitions du cycle de vie d'une offre (§7.4 « créer, modifier, dupliquer, mettre en pause et clôturer » ;
 * §15 « crée, publie, modifie, suspend et clôture ») : statuts de départ admis et statut d'arrivée.
 */
export const JOB_TRANSITIONS: Readonly<
  Record<
    Transition,
    { from: readonly JobOfferStatus[]; to: "PUBLISHED" | "PAUSED" | "CLOSED" | "ARCHIVED" }
  >
> = {
  publish: { from: ["DRAFT"], to: "PUBLISHED" },
  pause: { from: ["PUBLISHED"], to: "PAUSED" },
  resume: { from: ["PAUSED"], to: "PUBLISHED" },
  close: { from: ["PUBLISHED", "PAUSED"], to: "CLOSED" },
  archive: { from: ["DRAFT", "CLOSED"], to: "ARCHIVED" },
};

/** Statuts dans lesquels l'offre peut être modifiée (une offre clôturée ou archivée est figée). */
export const EDITABLE_STATUSES: readonly JobOfferStatus[] = ["DRAFT", "PUBLISHED", "PAUSED"];

/** Champs exigés pour publier : critères de recherche du CDC §6.4 (métier, ville, type de contrat ; O-036). */
export function missingForPublication(fields: {
  occupation_id?: string | null;
  city_id?: string | null;
  contract_type_id?: string | null;
}): RecruiterJobView["missingForPublication"] {
  const missing: RecruiterJobView["missingForPublication"] = [];
  if (fields.occupation_id === null || fields.occupation_id === undefined)
    missing.push("occupation");
  if (fields.city_id === null || fields.city_id === undefined) missing.push("city");
  if (fields.contract_type_id === null || fields.contract_type_id === undefined) {
    missing.push("contractType");
  }
  return missing;
}

function view(row: RecruiterJobRow): RecruiterJobView {
  const counts = row.application_counts ?? {};
  const byStatus = Object.fromEntries(
    APPLICATION_STATUSES.map((status) => [status, counts[status] ?? 0]),
  ) as RecruiterJobView["applications"]["byStatus"];
  return {
    id: row.id,
    status: row.status,
    open: row.open,
    title: row.title,
    description: row.description,
    missions: row.missions,
    occupation: row.occupation,
    sector: row.sector,
    city: row.city,
    contractType: row.contract_type,
    minExperienceYears: row.min_experience_years,
    remotePossible: row.remote_possible,
    requiresMobility: row.requires_mobility,
    closesAt: row.closes_at?.toISOString() ?? null,
    startDate: row.starts_on,
    educationLevel: row.education_level,
    skills: row.skills,
    languages: row.languages,
    missingForPublication: missingForPublication({
      occupation_id: row.occupation?.id ?? null,
      city_id: row.city?.id ?? null,
      contract_type_id: row.contract_type?.id ?? null,
    }),
    applications: {
      total: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
      byStatus,
    },
    publishedAt: row.published_at?.toISOString() ?? null,
    closedAt: row.closed_at?.toISOString() ?? null,
    archivedAt: row.archived_at?.toISOString() ?? null,
    removal:
      row.removed_at === null || row.removal_reason === null
        ? null
        : { reason: row.removal_reason, removedAt: row.removed_at.toISOString() },
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const conflict = (errors: ValidationIssue[]) =>
  new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, { errors });

/**
 * Offres de l'entreprise du recruteur connecté (§7.4). L'entreprise est celle de la session ; une offre d'une
 * autre entreprise est « introuvable » (404). Le modèle est celui du Lot 3.F : ce que publie le recruteur est
 * exactement ce que voient les candidats.
 */
@Injectable()
export class RecruiterJobsService {
  constructor(
    @Inject(RecruiterJobsRepository) private readonly jobs: RecruiterJobsRepository,
    @Inject(CompanyRepository) private readonly companies: CompanyRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
  ) {}

  async list(
    recruiter: RecruiterIdentity,
    query: RecruiterJobsQuery,
  ): Promise<Page<RecruiterJobView>> {
    const companyId = await this.company.requireCompanyId(recruiter);
    return toPage(await this.jobs.list(companyId, query), query.limit, view);
  }

  async get(recruiter: RecruiterIdentity, jobId: string): Promise<RecruiterJobView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const row = await this.jobs.find(companyId, jobId);
    if (row === undefined) throw notFound();
    return view(row);
  }

  /** Création : toujours un brouillon (publication par l'action dédiée). */
  async create(recruiter: RecruiterIdentity, input: JobOfferInput): Promise<RecruiterJobView> {
    const id = await this.companies.transaction(async (db) => {
      const companyId = await this.company.requireCompanyId(recruiter, db);
      await this.checkReferences(db, input);
      return this.jobs.insert(db, companyId, input);
    });
    return this.get(recruiter, id);
  }

  /** Modification (remplacement complet) d'un brouillon, d'une offre publiée ou en pause. */
  async update(
    recruiter: RecruiterIdentity,
    jobId: string,
    input: JobOfferInput,
  ): Promise<RecruiterJobView> {
    await this.companies.transaction(async (db) => {
      const companyId = await this.company.requireCompanyId(recruiter, db);
      const locked = await this.jobs.lock(db, companyId, jobId);
      if (locked === undefined) throw notFound();
      if (!EDITABLE_STATUSES.includes(locked.status)) {
        throw conflict([{ path: "status", code: "invalid_status" }]);
      }
      await this.checkReferences(db, input);
      // Une offre publiée ou en pause reste complète et sa date limite future.
      if (locked.status !== "DRAFT") {
        checkPublishable(
          {
            occupation_id: input.occupationId,
            city_id: input.cityId,
            contract_type_id: input.contractTypeId,
          },
          input.closesAt === null ? null : new Date(input.closesAt),
        );
      }
      await this.jobs.update(db, companyId, jobId, input);
    });
    return this.get(recruiter, jobId);
  }

  async transition(
    recruiter: RecruiterIdentity,
    jobId: string,
    transition: Transition,
  ): Promise<RecruiterJobView> {
    const rule = JOB_TRANSITIONS[transition];
    await this.companies.transaction(async (db) => {
      const companyId = await this.company.requireCompanyId(recruiter, db);
      const locked = await this.jobs.lock(db, companyId, jobId);
      if (locked === undefined) throw notFound();
      if (!rule.from.includes(locked.status)) {
        throw conflict([{ path: "status", code: "invalid_status" }]);
      }
      // Offre retirée par l'administration (Lot 10) : jamais republiée.
      if (locked.removed && rule.to === "PUBLISHED") {
        throw conflict([{ path: "status", code: "removed_by_moderation" }]);
      }
      if (rule.to === "PUBLISHED") {
        // Publication et réactivation : refusées à une entreprise refusée ou restreinte (Lot 3.K).
        await this.company.assertNotRestricted(companyId, db);
        checkPublishable(locked, locked.closes_at);
        await this.checkPublicationLimit(db, companyId);
      }
      await this.jobs.setStatus(db, companyId, jobId, rule.to);
    });
    return this.get(recruiter, jobId);
  }

  /** Duplication : nouvelle offre en brouillon, mêmes champs et critères (§7.4). */
  async duplicate(recruiter: RecruiterIdentity, jobId: string): Promise<RecruiterJobView> {
    const copy = await this.companies.transaction(async (db) => {
      const companyId = await this.company.requireCompanyId(recruiter, db);
      return this.jobs.duplicate(db, companyId, jobId);
    });
    if (copy === undefined) throw notFound();
    return this.get(recruiter, copy);
  }

  private async checkReferences(db: Queryable, input: JobOfferInput): Promise<void> {
    const issues = await this.jobs.unselectable(db, input);
    if (issues.length > 0) {
      throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
        errors: issues,
      });
    }
  }

  /**
   * §7.1 : sans vérification par l'administrateur, publication limitée. Plafond réglable (`recruiter_settings`) ;
   * publication refusée tant que la valeur n'est pas décidée (O-038). L'entreprise est verrouillée : deux publications
   * simultanées ne dépassent pas le plafond.
   */
  private async checkPublicationLimit(db: Queryable, companyId: string): Promise<void> {
    await this.companies.lockCompany(db, companyId);
    if ((await this.jobs.verificationStatus(db, companyId)) === "VERIFIED") return;
    const limit = await this.companies.unverifiedMaxOpenOffers(db);
    if (limit === null)
      throw conflict([{ path: "company", code: "publication_limit_unconfigured" }]);
    if ((await this.jobs.openOffers(db, companyId)) >= limit) {
      throw conflict([{ path: "company", code: "publication_limit" }]);
    }
  }
}

/** Offre publiable : métier, ville et type de contrat renseignés ; date limite absente ou future. */
function checkPublishable(
  fields: { occupation_id: string | null; city_id: string | null; contract_type_id: string | null },
  closesAt: Date | null,
): void {
  const missing = missingForPublication(fields).map((field) => ({
    path: field === "contractType" ? "contractTypeId" : `${field}Id`,
    code: "required",
  }));
  if (closesAt !== null && closesAt.getTime() <= Date.now()) {
    missing.push({ path: "closesAt", code: "past" });
  }
  if (missing.length > 0) throw conflict(missing);
}
