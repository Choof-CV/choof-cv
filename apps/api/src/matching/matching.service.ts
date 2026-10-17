import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { CandidateIdentity } from "../auth/candidate-ownership.js";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { summaryView } from "../candidate-jobs/candidate-jobs.service.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CompanyService } from "../recruiter/company.service.js";
import type { DiscoveryFilters } from "../recruiter/recruiter-discovery.schemas.js";
import { view as candidateView } from "../recruiter/recruiter-discovery.service.js";
import {
  CRITERIA,
  computeMatch,
  MATCHING_ENGINE_VERSION,
  type MatchResult,
  validWeights,
} from "./matching.engine.js";
import {
  MatchingRepository,
  type StoredMatchRow,
  weightsOf,
  type WeightsRow,
} from "./matching.repository.js";
import {
  type AuditScoreView,
  type BestCandidatesPage,
  encodeMatchCursor,
  type MatchView,
  type RecommendationsQuery,
  type RecommendationView,
  type RelevanceQuery,
  type RelevantCandidateView,
  type ScoresQuery,
  type WeightsInput,
  type WeightsView,
} from "./matching.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };

/** Taille des lots de calcul : bornée, quelle que soit la taille de la base. */
export const MATCHING_BATCH = 200;
/** Offres ouvertes prises en compte par le classement « meilleure correspondance » du fil (les plus récentes). */
export const BEST_MATCH_OFFERS = 20;

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const problem = (status: number, code: ErrorCode, errors: ValidationIssue[]) =>
  new ProblemException(status, code, { errors });

function matchView(row: StoredMatchRow): MatchView {
  return {
    score: row.score,
    components: row.components,
    reasons: row.reasons,
    weightsVersion: row.weights_id,
    engineVersion: row.engine_version,
    computedAt:
      row.computed_at instanceof Date
        ? row.computed_at.toISOString()
        : new Date(row.computed_at).toISOString(),
  };
}

function freshView(result: MatchResult, weights: WeightsRow, computedAt: Date): MatchView {
  return {
    score: result.score,
    components: result.components,
    reasons: result.reasons,
    weightsVersion: weights.id,
    engineVersion: MATCHING_ENGINE_VERSION,
    computedAt: computedAt.toISOString(),
  };
}

function weightsView(row: WeightsRow): WeightsView {
  return {
    version: row.id,
    ...weightsOf(row),
    reason: row.reason,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at.toISOString(),
  };
}

/** Page classée : `limit + 1` lignes lues ; curseur (score, identifiant) de la dernière ligne rendue. */
function toRankedPage<Row extends { cursor_score: number; cursor_id: string }, Item>(
  rows: Row[],
  limit: number,
  view: (row: Row) => Item,
): Page<Item> {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(view),
    nextCursor:
      rows.length > limit && last !== undefined
        ? encodeMatchCursor({ score: Number(last.cursor_score), id: last.cursor_id })
        : null,
  };
}

/**
 * Matching MVP (CDC §8) : score explicable de 0 à 100 sur 6 critères pondérés, recommandations d'offres au candidat,
 * tri par pertinence pour l'entreprise, pondérations administrables, raisons conservées (audit).
 *
 * Fraîcheur : la PREMIÈRE page d'une liste recalcule les scores concernés (par lots), les pages suivantes lisent
 * les scores conservés (pagination stable, sans doublon ni saut). L'explication d'un couple est toujours recalculée.
 */
@Injectable()
export class MatchingService {
  constructor(
    @Inject(MatchingRepository) private readonly matching: MatchingRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
  ) {}

  // Candidat (identité : session).

  async recommendations(
    candidate: CandidateIdentity,
    query: RecommendationsQuery,
  ): Promise<Page<RecommendationView>> {
    await this.requireProfile(candidate.userId);
    if (query.cursor === undefined) await this.refreshCandidate(candidate.userId);
    const rows = await this.matching.recommendations(candidate.userId, query);
    return toRankedPage(rows, query.limit, (row) => ({
      job: summaryView(row),
      match: matchView(row),
    }));
  }

  async jobMatch(candidate: CandidateIdentity, jobId: string): Promise<MatchView> {
    await this.requireProfile(candidate.userId);
    if (!(await this.matching.isRecommendable(candidate.userId, jobId))) throw notFound();
    return this.computePair(candidate.userId, jobId);
  }

  // Recruteur (entreprise : celle de la session).

  async relevantCandidates(
    recruiter: RecruiterIdentity,
    jobId: string,
    query: RelevanceQuery,
  ): Promise<Page<RelevantCandidateView>> {
    // Fil des talents : action sortante, refusée à une entreprise refusée ou restreinte (403, Lot 3.K).
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    if (!(await this.matching.companyOffer(companyId, jobId))) throw notFound();
    const { cursor, limit, ...filters } = query;
    if (cursor === undefined) await this.refreshOffer(companyId, jobId, filters);
    const rows = await this.matching.relevantCandidates(companyId, recruiter.userId, jobId, query);
    const items = await Promise.all(
      rows.slice(0, limit).map(async (row) => ({
        candidate: candidateView(row),
        // Candidat devenu visible depuis le calcul : score calculé maintenant (jamais masqué).
        match:
          row.score === null
            ? await this.computePair(row.candidate_user_id, jobId)
            : matchView(row as StoredMatchRow & typeof row),
      })),
    );
    const last = rows.slice(0, limit).at(-1);
    return {
      items,
      nextCursor:
        rows.length > limit && last !== undefined
          ? encodeMatchCursor({ score: Number(last.cursor_score), id: last.cursor_id })
          : null,
    };
  }

  /**
   * Fil des candidats classé par meilleure correspondance avec les offres ouvertes de l'entreprise (CDC §8) :
   * les plus pertinents d'abord, chacun avec l'offre pour laquelle il est proposé et l'explication ; tous les profils
   * visibles restent listés. Aucune offre ouverte : page vide, `basis = NO_OPEN_OFFER`.
   */
  async bestCandidates(
    recruiter: RecruiterIdentity,
    query: RelevanceQuery,
  ): Promise<BestCandidatesPage> {
    // Fil des talents : action sortante, refusée à une entreprise refusée ou restreinte (403, Lot 3.K).
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    const offers = await this.matching.openCompanyOffers(companyId, BEST_MATCH_OFFERS);
    if (offers.length === 0) return this.byCompanyProfile(companyId, recruiter.userId, query);
    const titles = new Map(offers.map((offer) => [offer.id, offer.title]));
    const offerIds = offers.map((offer) => offer.id);
    const { cursor, limit, ...filters } = query;
    if (cursor === undefined) {
      for (const offerId of offerIds) await this.refreshOffer(companyId, offerId, filters);
    }
    const rows = await this.matching.bestCandidates(companyId, recruiter.userId, offerIds, query);
    const page = rows.slice(0, limit);
    const items = await Promise.all(
      page.map(async (row) => {
        if (row.score !== null && row.best_offer_id !== null) {
          return {
            candidate: candidateView(row),
            match: matchView(row as StoredMatchRow & typeof row),
            offer: { id: row.best_offer_id, title: titles.get(row.best_offer_id) ?? "" },
          };
        }
        // Candidat devenu visible depuis le calcul : scores calculés maintenant (jamais masqué).
        let best: { offerId: string; match: MatchView } | undefined;
        for (const offerId of offerIds) {
          const match = await this.computePair(row.candidate_user_id, offerId);
          if (best === undefined || match.score > best.match.score) best = { offerId, match };
        }
        if (best === undefined) throw notFound();
        return {
          candidate: candidateView(row),
          match: best.match,
          offer: { id: best.offerId, title: titles.get(best.offerId) ?? "" },
        };
      }),
    );
    const last = page.at(-1);
    return {
      basis: "OPEN_OFFERS",
      items,
      nextCursor:
        rows.length > limit && last !== undefined
          ? encodeMatchCursor({ score: Number(last.cursor_score), id: last.cursor_id })
          : null,
    };
  }

  /**
   * Sans offre ouverte : classement par le PROFIL de l'entreprise (secteur, ville, métier et compétences de ses
   * offres passées ; demande de Choof CV du 17/10/2026). Calcul à la demande sur tous les candidats visibles
   * retenus par les filtres (par lots), non conservé ; pagination (score, compte) stable tant que les données ne
   * changent pas. Rien de connu sur l'entreprise : `NO_OPEN_OFFER` (fil par date).
   */
  private async byCompanyProfile(
    companyId: string,
    recruiterUserId: string,
    query: RelevanceQuery,
  ): Promise<BestCandidatesPage> {
    const profile = await this.matching.companyProfileFeatures(companyId);
    if (profile === undefined) return { basis: "NO_OPEN_OFFER", items: [], nextCursor: null };
    const weights = await this.matching.currentWeights();
    const { cursor, limit, ...filters } = query;
    const scored: { userId: string; result: MatchResult }[] = [];
    let afterId: string | null = null;
    for (;;) {
      const ids = await this.matching.visibleCandidateIds(
        companyId,
        filters,
        afterId,
        MATCHING_BATCH,
      );
      if (ids.length === 0) break;
      for (const [userId, candidate] of await this.matching.candidateFeatures(ids)) {
        scored.push({ userId, result: computeMatch(candidate, profile, weightsOf(weights)) });
      }
      afterId = ids.at(-1) ?? null;
      if (ids.length < MATCHING_BATCH) break;
    }
    // Score décroissant, puis compte décroissant (ordre total, comme les autres listes par pertinence).
    scored.sort(
      (a, b) =>
        b.result.score - a.result.score || (a.userId < b.userId ? 1 : a.userId > b.userId ? -1 : 0),
    );
    const remaining =
      cursor === undefined
        ? scored
        : scored.filter(
            (item) =>
              item.result.score < cursor.score ||
              (item.result.score === cursor.score && item.userId < cursor.id),
          );
    const page = remaining.slice(0, limit);
    const rows = new Map(
      (
        await this.matching.discoveryRowsFor(
          companyId,
          recruiterUserId,
          page.map((item) => item.userId),
        )
      ).map((row) => [row.candidate_user_id, row]),
    );
    const computedAt = new Date();
    const items = page.flatMap((item) => {
      const row = rows.get(item.userId);
      return row === undefined
        ? []
        : [
            {
              candidate: candidateView(row),
              match: freshView(item.result, weights, computedAt),
              offer: null,
            },
          ];
    });
    const last = page.at(-1);
    return {
      basis: "COMPANY_PROFILE",
      items,
      nextCursor:
        remaining.length > limit && last !== undefined
          ? encodeMatchCursor({ score: last.result.score, id: last.userId })
          : null,
    };
  }

  /** Score du candidat d'une candidature reçue pour son offre (lecture permise même entreprise restreinte). */
  async applicationMatch(recruiter: RecruiterIdentity, applicationId: string): Promise<MatchView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const pair = await this.matching.applicationPair(companyId, applicationId);
    if (pair === undefined) throw notFound();
    return this.computePair(pair.candidate_user_id, pair.job_offer_id);
  }

  // Administration (§10 « Paramètres » : pondérations du matching).

  async weights(): Promise<{ current: WeightsView; history: WeightsView[] }> {
    const history = await this.matching.weightsHistory(50);
    const current = history[0];
    if (current === undefined) throw new Error("matching_weights vide");
    return { current: weightsView(current), history: history.map(weightsView) };
  }

  /** Nouvelle version des pondérations (auteur et motif conservés) ; somme différente de 100 → 422. */
  async setWeights(userId: string, input: WeightsInput): Promise<WeightsView> {
    const weights = Object.fromEntries(CRITERIA.map((criterion) => [criterion, input[criterion]]));
    if (!validWeights(weights as Record<(typeof CRITERIA)[number], number>)) {
      throw problem(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.UNPROCESSABLE_CONTENT, [
        { path: "weights", code: "sum_must_be_100" },
      ]);
    }
    return weightsView(await this.matching.insertWeights(input, userId));
  }

  async auditScores(query: ScoresQuery): Promise<Page<AuditScoreView>> {
    const rows = await this.matching.auditScores(query);
    return toRankedPage(rows, query.limit, (row) => ({
      candidateUserId: row.candidate_user_id,
      jobOfferId: row.job_offer_id,
      match: matchView(row),
    }));
  }

  // Calcul.

  private async requireProfile(userId: string): Promise<void> {
    if (!(await this.matching.profileExists(userId))) {
      throw problem(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [
        { path: "profile", code: "required" },
      ]);
    }
  }

  /** Recalcule et conserve le score d'un couple. */
  private async computePair(candidateUserId: string, jobId: string): Promise<MatchView> {
    const weights = await this.matching.currentWeights();
    const [candidates, offers] = await Promise.all([
      this.matching.candidateFeatures([candidateUserId]),
      this.matching.offerFeatures([jobId]),
    ]);
    const candidate = candidates.get(candidateUserId);
    const offer = offers.get(jobId);
    if (candidate === undefined || offer === undefined) throw notFound();
    const result = computeMatch(candidate, offer, weightsOf(weights));
    await this.matching.saveScores(weights.id, MATCHING_ENGINE_VERSION, [
      { candidateUserId, jobOfferId: jobId, result },
    ]);
    return freshView(result, weights, new Date());
  }

  /** Scores du candidat pour toutes les offres recommandables, par lots. */
  private async refreshCandidate(candidateUserId: string): Promise<void> {
    const weights = await this.matching.currentWeights();
    const candidate = (await this.matching.candidateFeatures([candidateUserId])).get(
      candidateUserId,
    );
    if (candidate === undefined) return;
    let afterId: string | null = null;
    for (;;) {
      const ids = await this.matching.recommendableOfferIds(
        candidateUserId,
        afterId,
        MATCHING_BATCH,
      );
      if (ids.length === 0) return;
      const offers = await this.matching.offerFeatures(ids);
      await this.matching.saveScores(
        weights.id,
        MATCHING_ENGINE_VERSION,
        [...offers].map(([jobOfferId, offer]) => ({
          candidateUserId,
          jobOfferId,
          result: computeMatch(candidate, offer, weightsOf(weights)),
        })),
      );
      afterId = ids.at(-1) ?? null;
      if (ids.length < MATCHING_BATCH) return;
    }
  }

  /** Scores de l'offre pour tous les candidats visibles retenus par les filtres, par lots. */
  private async refreshOffer(
    companyId: string,
    jobId: string,
    filters: DiscoveryFilters,
  ): Promise<void> {
    const weights = await this.matching.currentWeights();
    const offer = (await this.matching.offerFeatures([jobId])).get(jobId);
    if (offer === undefined) return;
    let afterId: string | null = null;
    for (;;) {
      const ids = await this.matching.visibleCandidateIds(
        companyId,
        filters,
        afterId,
        MATCHING_BATCH,
      );
      if (ids.length === 0) return;
      const candidates = await this.matching.candidateFeatures(ids);
      await this.matching.saveScores(
        weights.id,
        MATCHING_ENGINE_VERSION,
        [...candidates].map(([candidateUserId, candidate]) => ({
          candidateUserId,
          jobOfferId: jobId,
          result: computeMatch(candidate, offer, weightsOf(weights)),
        })),
      );
      afterId = ids.at(-1) ?? null;
      if (ids.length < MATCHING_BATCH) return;
    }
  }
}
