import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { type CandidateIdentity, ownedByCandidate } from "../auth/candidate-ownership.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CandidateProfileRepository, type ProfileRow } from "./candidate-profile.repository.js";
import type { ProfileInput, ProfileView } from "./candidate-profile.schemas.js";
import type { SearchPreferences } from "./search-preferences.schemas.js";

const ownerOf = (row: ProfileRow) => row.user_id;

function toView(row: ProfileRow): ProfileView {
  return {
    firstName: row.first_name,
    lastName: row.last_name,
    headline: row.headline,
    city: row.city,
    mobilityRegions: row.mobility_regions,
    availability: row.availability,
    availableFrom: row.available_from,
    workTypes: row.work_types,
    visibility: row.visibility,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** Date du jour (UTC) au format `AAAA-MM-JJ`. */
function today(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Profil de base du candidat connecté : le propriétaire est TOUJOURS `candidate.userId` (session).
 * Validation serveur complète avant écriture ; PostgreSQL reste la dernière barrière (contraintes).
 */
@Injectable()
export class CandidateProfileService {
  constructor(
    @Inject(CandidateProfileRepository) private readonly repository: CandidateProfileRepository,
  ) {}

  preferences(candidate: CandidateIdentity) {
    return this.repository.preferences(candidate.userId);
  }
  async savePreferences(candidate: CandidateIdentity, input: SearchPreferences) {
    return this.repository.transaction(async (db) => {
      if (await this.repository.invalidPreferences(db, input))
        throw invalid([{ path: "preferences", code: "unknown_or_inactive" }]);
      await this.repository.savePreferences(db, candidate.userId, input);
      return this.repository.preferences(candidate.userId, db);
    });
  }

  /** Profil du candidat connecté, ou `null` s'il n'a pas encore été créé. */
  async get(candidate: CandidateIdentity): Promise<ProfileView | null> {
    const row = await this.repository.findByOwner(candidate.userId);
    return row === null ? null : toView(ownedByCandidate(row, candidate, ownerOf));
  }

  /** Crée ou remplace le profil de base du candidat connecté. */
  async save(
    candidate: CandidateIdentity,
    input: ProfileInput,
    now = new Date(),
  ): Promise<ProfileView> {
    if (input.availableFrom !== null && input.availableFrom < today(now)) {
      throw invalid([{ path: "availableFrom", code: "date_in_past" }]);
    }
    const row = await this.repository.transaction(async (db) => {
      const issues: ValidationIssue[] = [];
      if (input.cityId !== null && !(await this.repository.isActiveCity(db, input.cityId))) {
        issues.push({ path: "cityId", code: "unknown_or_inactive" });
      }
      for (const regionId of await this.repository.invalidRegionIds(db, input.mobilityRegionIds)) {
        const index = input.mobilityRegionIds.indexOf(regionId);
        issues.push({ path: `mobilityRegionIds.${index}`, code: "unknown_or_inactive" });
      }
      if (issues.length > 0) {
        throw invalid(issues);
      }
      await this.repository.upsert(db, candidate.userId, input);
      return this.repository.findByOwner(candidate.userId, db);
    });
    return toView(ownedByCandidate(row, candidate, ownerOf));
  }
}

function invalid(errors: ValidationIssue[]): ProblemException {
  return new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, { errors });
}
