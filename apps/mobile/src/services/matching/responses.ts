import { isListOf, isNumber, isOneOf, isPageOf, isRecord, isText } from "../api/shape.ts";
import { isDiscoveryCandidate } from "../discovery/responses.ts";
import { isJobSummary } from "../jobs/responses.ts";
import type { Page } from "../jobs/types.ts";
import {
  BEST_BASES,
  type BestCandidate,
  type BestCandidatesPage,
  type Match,
  MATCH_CRITERIA,
  MATCH_STATUSES,
  type MatchComponent,
  type MatchReason,
  type Recommendation,
  type RelevantCandidate,
} from "./types.ts";

// Contrôle des réponses 2xx du matching (apps/api/src/matching/matching.schemas.ts) : critères, statuts et bornes
// exactement ceux de l'API ; une forme inattendue devient une erreur `parse`, jamais un score douteux.

const isCriterion = (value: unknown) => isOneOf(MATCH_CRITERIA, value);

function isComponent(value: unknown): value is MatchComponent {
  if (!isRecord(value)) return false;
  const { weight, ratio, points, details } = value;
  return (
    isCriterion(value["criterion"]) &&
    isNumber(weight) &&
    weight >= 0 &&
    weight <= 100 &&
    isNumber(ratio) &&
    ratio >= 0 &&
    ratio <= 1 &&
    isNumber(points) &&
    points >= 0 &&
    points <= weight &&
    isOneOf(MATCH_STATUSES, value["status"]) &&
    isText(value["code"]) &&
    isRecord(details) &&
    !Array.isArray(details)
  );
}

function isReason(value: unknown): value is MatchReason {
  return (
    isRecord(value) &&
    (value["kind"] === "STRENGTH" || value["kind"] === "GAP") &&
    isCriterion(value["criterion"]) &&
    isText(value["code"]) &&
    isNumber(value["points"]) &&
    isNumber(value["lost"])
  );
}

/** Score : entier de 0 à 100, les 6 critères du §8 une fois chacun, dans l'ordre du CDC. */
export function isMatch(value: unknown): value is Match {
  if (!isRecord(value)) return false;
  const { score, components } = value;
  return (
    isNumber(score) &&
    Number.isInteger(score) &&
    score >= 0 &&
    score <= 100 &&
    isListOf(components, isComponent) &&
    components.length === MATCH_CRITERIA.length &&
    components.every((item, index) => item.criterion === MATCH_CRITERIA[index]) &&
    isListOf(value["reasons"], isReason) &&
    isNumber(value["weightsVersion"]) &&
    isNumber(value["engineVersion"]) &&
    isText(value["computedAt"])
  );
}

export const isMatchResponse = (value: unknown): value is { match: Match } =>
  isRecord(value) && isMatch(value["match"]);

const isRecommendation = (value: unknown): value is Recommendation =>
  isRecord(value) && isJobSummary(value["job"]) && isMatch(value["match"]);

const isRelevantCandidate = (value: unknown): value is RelevantCandidate =>
  isRecord(value) && isDiscoveryCandidate(value["candidate"]) && isMatch(value["match"]);

export const isRecommendationsPage = (value: unknown): value is Page<Recommendation> =>
  isPageOf(value, isRecommendation);

export const isRelevantCandidatesPage = (value: unknown): value is Page<RelevantCandidate> =>
  isPageOf(value, isRelevantCandidate);

const isProposedOffer = (value: unknown): value is BestCandidate["offer"] =>
  value === null || (isRecord(value) && isText(value["id"]) && typeof value["title"] === "string");

const isBestCandidate = (value: unknown): value is BestCandidate =>
  isRecord(value) && isRelevantCandidate(value) && isProposedOffer(value["offer"]);

export const isBestCandidatesPage = (value: unknown): value is BestCandidatesPage =>
  isRecord(value) &&
  isOneOf(BEST_BASES, value["basis"]) &&
  isPageOf({ items: value["items"], nextCursor: value["nextCursor"] }, isBestCandidate);
