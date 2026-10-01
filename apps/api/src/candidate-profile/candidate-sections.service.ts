import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { type CandidateIdentity, ownedByCandidate } from "../auth/candidate-ownership.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CandidateProfileRepository } from "./candidate-profile.repository.js";
import {
  CandidateSectionsRepository,
  type EducationRow,
  type ExperienceRow,
  type LanguageRow,
  type Section,
  type SkillProposalRow,
  type SkillRow,
} from "./candidate-sections.repository.js";
import {
  type EducationInput,
  type EducationView,
  type ExperienceInput,
  type ExperienceView,
  type LanguageLevel,
  type LanguageView,
  SECTION_LIMITS,
  type SkillProposalView,
  type SkillView,
} from "./candidate-sections.schemas.js";

const ownerOf = (row: { user_id: string }) => row.user_id;

function experienceView(row: ExperienceRow): ExperienceView {
  return {
    id: row.id,
    jobTitle: row.job_title,
    companyName: row.company_name,
    startMonth: row.start_month,
    endMonth: row.end_month,
    isCurrent: row.is_current,
    description: row.description,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function educationView(row: EducationRow): EducationView {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    institution: row.institution,
    educationLevel: row.education_level,
    startYear: row.start_year,
    endYear: row.end_year,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const skillView = (row: SkillRow): SkillView => row.skill;

function skillProposalView(row: SkillProposalRow): SkillProposalView {
  return {
    id: row.id,
    label: row.label,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** Violation d'unicité PostgreSQL (propositions équivalentes envoyées en même temps). */
const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";

function languageView(row: LanguageRow): LanguageView {
  return {
    language: row.language,
    level: row.level,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * Expériences, formations, compétences et langues du candidat connecté (CDC §6.2). Le propriétaire est
 * TOUJOURS `candidate.userId` (session) : chaque requête SQL est filtrée par ce propriétaire, et
 * `ownedByCandidate` reste le filet de sécurité (404 pour un élément absent ou d'un autre candidat).
 * Un élément ne peut être ajouté qu'à un profil de base existant (409 CONFLICT, `profile.required`).
 */
@Injectable()
export class CandidateSectionsService {
  constructor(
    @Inject(CandidateProfileRepository) private readonly profiles: CandidateProfileRepository,
    @Inject(CandidateSectionsRepository) private readonly sections: CandidateSectionsRepository,
  ) {}

  /** Transaction d'ajout : profil existant (verrouillé) et limite du nombre d'éléments. */
  private addTo<T>(
    candidate: CandidateIdentity,
    section: Section,
    work: (db: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    return this.profiles.transaction(async (db) => {
      if (!(await this.sections.lockProfile(db, candidate.userId))) {
        throw conflict([{ path: "profile", code: "required" }]);
      }
      if ((await this.sections.count(db, section, candidate.userId)) >= SECTION_LIMITS[section]) {
        throw conflict([{ path: "", code: "limit_reached" }]);
      }
      return work(db);
    });
  }

  // Expériences.

  async listExperiences(candidate: CandidateIdentity): Promise<ExperienceView[]> {
    const rows = await this.sections.listExperiences(candidate.userId);
    return rows.map((row) => experienceView(ownedByCandidate(row, candidate, ownerOf)));
  }

  async addExperience(
    candidate: CandidateIdentity,
    input: ExperienceInput,
  ): Promise<ExperienceView> {
    const row = await this.addTo(candidate, "experiences", (db) =>
      this.sections.insertExperience(db, candidate.userId, input),
    );
    return experienceView(ownedByCandidate(row, candidate, ownerOf));
  }

  async replaceExperience(
    candidate: CandidateIdentity,
    id: string,
    input: ExperienceInput,
  ): Promise<ExperienceView> {
    const row = await this.profiles.transaction((db) =>
      this.sections.updateExperience(db, candidate.userId, id, input),
    );
    return experienceView(ownedByCandidate(row, candidate, ownerOf));
  }

  async removeExperience(candidate: CandidateIdentity, id: string): Promise<void> {
    ownedByCandidate(
      await this.sections.deleteById("experiences", candidate.userId, id),
      candidate,
      ownerOf,
    );
  }

  // Formations.

  async listEducations(candidate: CandidateIdentity): Promise<EducationView[]> {
    const rows = await this.sections.listEducations(candidate.userId);
    return rows.map((row) => educationView(ownedByCandidate(row, candidate, ownerOf)));
  }

  async addEducation(candidate: CandidateIdentity, input: EducationInput): Promise<EducationView> {
    const row = await this.addTo(candidate, "educations", async (db) => {
      await this.checkEducationLevel(db, input);
      return this.sections.insertEducation(db, candidate.userId, input);
    });
    return educationView(ownedByCandidate(row, candidate, ownerOf));
  }

  async replaceEducation(
    candidate: CandidateIdentity,
    id: string,
    input: EducationInput,
  ): Promise<EducationView> {
    const row = await this.profiles.transaction(async (db) => {
      await this.checkEducationLevel(db, input);
      return this.sections.updateEducation(db, candidate.userId, id, input);
    });
    return educationView(ownedByCandidate(row, candidate, ownerOf));
  }

  async removeEducation(candidate: CandidateIdentity, id: string): Promise<void> {
    ownedByCandidate(
      await this.sections.deleteById("educations", candidate.userId, id),
      candidate,
      ownerOf,
    );
  }

  private async checkEducationLevel(db: pg.PoolClient, input: EducationInput): Promise<void> {
    if (
      input.educationLevelId !== null &&
      !(await this.sections.isActiveEducationLevel(db, input.educationLevelId))
    ) {
      throw invalid([{ path: "educationLevelId", code: "unknown_or_inactive" }]);
    }
  }

  // Compétences.

  async listSkills(candidate: CandidateIdentity): Promise<SkillView[]> {
    const rows = await this.sections.listSkills(candidate.userId);
    return rows.map((row) => skillView(ownedByCandidate(row, candidate, ownerOf)));
  }

  /** Ajoute une compétence du référentiel : existante, active et APPROVED uniquement ; sans doublon. */
  async addSkill(candidate: CandidateIdentity, skillId: string): Promise<SkillView> {
    const row = await this.addTo(candidate, "skills", async (db) => {
      if (!(await this.sections.isSelectableSkill(db, skillId))) {
        throw invalid([{ path: "skillId", code: "unknown_or_inactive" }]);
      }
      const added = await this.sections.insertSkill(db, candidate.userId, skillId);
      if (added === undefined) {
        throw conflict([{ path: "skillId", code: "already_added" }]);
      }
      return added;
    });
    return skillView(ownedByCandidate(row, candidate, ownerOf));
  }

  async removeSkill(candidate: CandidateIdentity, skillId: string): Promise<void> {
    ownedByCandidate(
      await this.sections.deleteSkill(candidate.userId, skillId),
      candidate,
      ownerOf,
    );
  }

  // Propositions de compétences (§6.2 « ajout manuel contrôlé »).

  async listSkillProposals(candidate: CandidateIdentity): Promise<SkillProposalView[]> {
    const rows = await this.sections.listSkillProposals(candidate.userId);
    return rows.map((row) => skillProposalView(ownedByCandidate(row, candidate, ownerOf)));
  }

  /**
   * Proposition d'une compétence absente du catalogue : créée PENDING, jamais ajoutée au catalogue `skills`
   * ni aux compétences du profil. Refus (409) si elle figure déjà au catalogue (à sélectionner) ou si une
   * proposition équivalente (normalisée) est déjà en attente ou acceptée pour ce candidat.
   */
  async addSkillProposal(
    candidate: CandidateIdentity,
    rawLabel: string,
  ): Promise<SkillProposalView> {
    const label = rawLabel.replace(/\s+/gu, " ");
    try {
      const row = await this.addTo(candidate, "skillProposals", async (db) => {
        if (await this.sections.isInSkillCatalog(db, label)) {
          throw conflict([{ path: "label", code: "in_catalog" }]);
        }
        if (await this.sections.hasActiveSkillProposal(db, candidate.userId, label)) {
          throw conflict([{ path: "label", code: "already_proposed" }]);
        }
        return this.sections.insertSkillProposal(db, candidate.userId, label);
      });
      return skillProposalView(ownedByCandidate(row, candidate, ownerOf));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict([{ path: "label", code: "already_proposed" }]);
      }
      throw error;
    }
  }

  /** Retrait d'une proposition en attente ou refusée ; une proposition acceptée n'est pas retirable. */
  async removeSkillProposal(candidate: CandidateIdentity, id: string): Promise<void> {
    await this.profiles.transaction(async (db) => {
      const row = ownedByCandidate(
        await this.sections.findSkillProposal(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      if (row.status === "APPROVED") {
        throw conflict([{ path: "", code: "not_withdrawable" }]);
      }
      await this.sections.deleteSkillProposal(db, candidate.userId, id);
    });
  }

  // Langues.

  async listLanguages(candidate: CandidateIdentity): Promise<LanguageView[]> {
    const rows = await this.sections.listLanguages(candidate.userId);
    return rows.map((row) => languageView(ownedByCandidate(row, candidate, ownerOf)));
  }

  /** Déclare une langue du référentiel (active) avec son niveau ; une langue au plus une fois. */
  async addLanguage(
    candidate: CandidateIdentity,
    languageId: string,
    level: LanguageLevel,
  ): Promise<LanguageView> {
    const row = await this.addTo(candidate, "languages", async (db) => {
      if (!(await this.sections.isActiveLanguage(db, languageId))) {
        throw invalid([{ path: "languageId", code: "unknown_or_inactive" }]);
      }
      const added = await this.sections.insertLanguage(db, candidate.userId, languageId, level);
      if (added === undefined) {
        throw conflict([{ path: "languageId", code: "already_added" }]);
      }
      return added;
    });
    return languageView(ownedByCandidate(row, candidate, ownerOf));
  }

  async changeLanguageLevel(
    candidate: CandidateIdentity,
    languageId: string,
    level: LanguageLevel,
  ): Promise<LanguageView> {
    const row = await this.sections.updateLanguageLevel(candidate.userId, languageId, level);
    return languageView(ownedByCandidate(row, candidate, ownerOf));
  }

  async removeLanguage(candidate: CandidateIdentity, languageId: string): Promise<void> {
    ownedByCandidate(
      await this.sections.deleteLanguage(candidate.userId, languageId),
      candidate,
      ownerOf,
    );
  }
}

function invalid(errors: ValidationIssue[]): ProblemException {
  return new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, { errors });
}

function conflict(errors: ValidationIssue[]): ProblemException {
  return new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, { errors });
}
