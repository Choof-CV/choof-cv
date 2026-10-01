import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import type {
  CandidateLanguage,
  CandidateSkill,
  Education,
  EducationInput,
  Experience,
  ExperienceInput,
  LanguageLevel,
  SkillProposal,
} from "./types.ts";

type Items<T> = { items: T[] };

/**
 * Expériences, formations, compétences et langues du candidat connecté (session obligatoire, rôle
 * CANDIDAT). Les identifiants d'URL désignent un élément ou un référentiel, jamais un candidat.
 */
export function createSectionsApi(client: ApiClient) {
  const base = "/v1/candidate";
  const id = (value: string) => encodeURIComponent(value);
  return {
    experiences: {
      list: (token: string): Promise<ApiResult<Items<Experience>>> =>
        client.get(`${base}/experiences`, { token }),
      add: (
        token: string,
        input: ExperienceInput,
      ): Promise<ApiResult<{ experience: Experience }>> =>
        client.post(`${base}/experiences`, input, { token }),
      replace: (
        token: string,
        experienceId: string,
        input: ExperienceInput,
      ): Promise<ApiResult<{ experience: Experience }>> =>
        client.put(`${base}/experiences/${id(experienceId)}`, input, { token }),
      remove: (token: string, experienceId: string): Promise<ApiResult<undefined>> =>
        client.delete(`${base}/experiences/${id(experienceId)}`, { token }),
    },
    educations: {
      list: (token: string): Promise<ApiResult<Items<Education>>> =>
        client.get(`${base}/educations`, { token }),
      add: (token: string, input: EducationInput): Promise<ApiResult<{ education: Education }>> =>
        client.post(`${base}/educations`, input, { token }),
      replace: (
        token: string,
        educationId: string,
        input: EducationInput,
      ): Promise<ApiResult<{ education: Education }>> =>
        client.put(`${base}/educations/${id(educationId)}`, input, { token }),
      remove: (token: string, educationId: string): Promise<ApiResult<undefined>> =>
        client.delete(`${base}/educations/${id(educationId)}`, { token }),
    },
    skills: {
      list: (token: string): Promise<ApiResult<Items<CandidateSkill>>> =>
        client.get(`${base}/skills`, { token }),
      add: (token: string, skillId: string): Promise<ApiResult<{ skill: CandidateSkill }>> =>
        client.post(`${base}/skills`, { skillId }, { token }),
      remove: (token: string, skillId: string): Promise<ApiResult<undefined>> =>
        client.delete(`${base}/skills/${id(skillId)}`, { token }),
    },
    skillProposals: {
      list: (token: string): Promise<ApiResult<Items<SkillProposal>>> =>
        client.get(`${base}/skill-proposals`, { token }),
      /** Proposition d'une compétence absente du catalogue : créée « en attente » (PENDING) par l'API. */
      add: (token: string, label: string): Promise<ApiResult<{ proposal: SkillProposal }>> =>
        client.post(`${base}/skill-proposals`, { label }, { token }),
      remove: (token: string, proposalId: string): Promise<ApiResult<undefined>> =>
        client.delete(`${base}/skill-proposals/${id(proposalId)}`, { token }),
    },
    languages: {
      list: (token: string): Promise<ApiResult<Items<CandidateLanguage>>> =>
        client.get(`${base}/languages`, { token }),
      add: (
        token: string,
        languageId: string,
        level: LanguageLevel,
      ): Promise<ApiResult<{ language: CandidateLanguage }>> =>
        client.post(`${base}/languages`, { languageId, level }, { token }),
      changeLevel: (
        token: string,
        languageId: string,
        level: LanguageLevel,
      ): Promise<ApiResult<{ language: CandidateLanguage }>> =>
        client.put(`${base}/languages/${id(languageId)}`, { level }, { token }),
      remove: (token: string, languageId: string): Promise<ApiResult<undefined>> =>
        client.delete(`${base}/languages/${id(languageId)}`, { token }),
    },
  };
}

export type SectionsApi = ReturnType<typeof createSectionsApi>;
