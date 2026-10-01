import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { isRtlLanguage } from "../../i18n/languages.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { referentialLabel } from "../referentials/label.ts";
import { filterReferentials, normalizeSearch } from "../referentials/search.ts";
import { describeSectionError } from "./errors.ts";
import {
  cleanProposalLabel,
  EMPTY_EDUCATION,
  EMPTY_EXPERIENCE,
  educationFormFrom,
  experienceFormFrom,
  formatMonth,
  parseMonth,
  parseYear,
  proposalKey,
  type SectionErrorKey,
  toEducationInput,
  toExperienceInput,
  validateEducationForm,
  validateExperienceForm,
  validateSkillProposal,
} from "./forms.ts";
import { createSectionsApi } from "./sectionsApi.ts";
import type { Education, Experience, SkillProposal } from "./types.ts";

// Valeurs de TEST uniquement.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const OWNER_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];

const EXPERIENCE: Experience = {
  id: ID,
  jobTitle: "Poste test",
  companyName: "Entreprise test",
  startMonth: "2022-03",
  endMonth: "2024-01",
  isCurrent: false,
  description: "Mission 1\nMission 2",
  createdAt: "2026-09-28T00:00:00.000Z",
  updatedAt: "2026-09-28T00:00:00.000Z",
};
const EDUCATION: Education = {
  id: ID,
  kind: "DEGREE",
  title: "Diplôme test",
  institution: "Établissement test",
  educationLevel: { id: ID, code: "TEST_LEVEL", labelFr: "Niveau test", labelAr: "مستوى تجريبي" },
  startYear: 2015,
  endYear: 2018,
  createdAt: "2026-09-28T00:00:00.000Z",
  updatedAt: "2026-09-28T00:00:00.000Z",
};

const PROPOSAL: SkillProposal = {
  id: ID,
  label: "Compétence libre test",
  status: "PENDING",
  createdAt: "2026-09-28T00:00:00.000Z",
  updatedAt: "2026-09-28T00:00:00.000Z",
};

const received: { method: string; url: string; authorization?: string; body: unknown }[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        url: request.url ?? "",
        authorization: request.headers.authorization,
        body: raw === "" ? undefined : JSON.parse(raw),
      });
      if (request.headers.authorization === "Bearer expire") {
        response.writeHead(401, { "content-type": "application/problem+json" });
        response.end(
          JSON.stringify({ type: "x", title: "Unauthorized", status: 401, code: "UNAUTHORIZED" }),
        );
        return;
      }
      if (request.method === "POST" && request.url === "/v1/candidate/skill-proposals") {
        const { label } = JSON.parse(raw) as { label: string };
        if (label === "Doublon") {
          response.writeHead(409, { "content-type": "application/problem+json" });
          response.end(
            JSON.stringify({
              type: "x",
              title: "Conflict",
              status: 409,
              code: "CONFLICT",
              errors: [{ path: "label", code: "already_proposed" }],
            }),
          );
          return;
        }
        response.writeHead(201, { "content-type": "application/json" });
        response.end(JSON.stringify({ proposal: { ...PROPOSAL, label } }));
        return;
      }
      if (request.method === "DELETE") {
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(request.method === "POST" ? 201 : 200, {
        "content-type": "application/json",
      });
      response.end(JSON.stringify({ items: [] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("client des rubriques (/v1/candidate/…)", () => {
  it("chaque appel porte le jeton de session ; méthodes et chemins attendus", async () => {
    const api = createSectionsApi(createApiClient({ baseUrl }));
    await api.experiences.list("jeton");
    await api.experiences.add("jeton", toExperienceInput(experienceFormFrom(EXPERIENCE)));
    await api.experiences.replace("jeton", ID, toExperienceInput(experienceFormFrom(EXPERIENCE)));
    await api.experiences.remove("jeton", ID);
    await api.educations.list("jeton");
    await api.educations.add("jeton", toEducationInput(educationFormFrom(EDUCATION)));
    await api.educations.replace("jeton", ID, toEducationInput(educationFormFrom(EDUCATION)));
    await api.educations.remove("jeton", ID);
    await api.skills.list("jeton");
    await api.skills.add("jeton", ID);
    await api.skills.remove("jeton", ID);
    await api.languages.list("jeton");
    await api.languages.add("jeton", ID, "FLUENT");
    await api.languages.changeLevel("jeton", ID, "NATIVE");
    await api.languages.remove("jeton", ID);
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "GET /v1/candidate/experiences",
        "POST /v1/candidate/experiences",
        `PUT /v1/candidate/experiences/${ID}`,
        `DELETE /v1/candidate/experiences/${ID}`,
        "GET /v1/candidate/educations",
        "POST /v1/candidate/educations",
        `PUT /v1/candidate/educations/${ID}`,
        `DELETE /v1/candidate/educations/${ID}`,
        "GET /v1/candidate/skills",
        "POST /v1/candidate/skills",
        `DELETE /v1/candidate/skills/${ID}`,
        "GET /v1/candidate/languages",
        "POST /v1/candidate/languages",
        `PUT /v1/candidate/languages/${ID}`,
        `DELETE /v1/candidate/languages/${ID}`,
      ],
    );
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
  });

  it("corps envoyés : champs du formulaire uniquement, jamais d'identifiant de propriétaire", async () => {
    const api = createSectionsApi(createApiClient({ baseUrl }));
    await api.experiences.add("jeton", toExperienceInput(experienceFormFrom(EXPERIENCE)));
    await api.educations.add("jeton", toEducationInput(educationFormFrom(EDUCATION)));
    await api.skills.add("jeton", ID);
    await api.languages.add("jeton", ID, "BASIC");
    await api.languages.changeLevel("jeton", ID, "FLUENT");
    const bodies = received.splice(0).map((call) => call.body as Record<string, unknown>);
    assert.deepEqual(bodies, [
      {
        jobTitle: "Poste test",
        companyName: "Entreprise test",
        startMonth: "2022-03",
        endMonth: "2024-01",
        isCurrent: false,
        description: "Mission 1\nMission 2",
      },
      {
        kind: "DEGREE",
        title: "Diplôme test",
        institution: "Établissement test",
        educationLevelId: ID,
        startYear: 2015,
        endYear: 2018,
      },
      { skillId: ID },
      { languageId: ID, level: "BASIC" },
      { level: "FLUENT" },
    ]);
    for (const body of bodies) {
      for (const key of OWNER_KEYS) assert.equal(key in body, false, key);
    }
  });

  it("suppression : 204 sans corps → succès ; session expirée (401) → retour à la connexion", async () => {
    const api = createSectionsApi(createApiClient({ baseUrl }));
    const removed = await api.skills.remove("jeton", ID);
    assert.equal(removed.ok, true);
    assert.equal(removed.ok && removed.status, 204);
    assert.equal(removed.ok && removed.data, undefined);
    const expired = await api.languages.list("expire");
    assert.equal(expired.ok, false);
    const view = !expired.ok ? describeSectionError(expired.error) : null;
    assert.deepEqual(view, {
      key: "sections.errors.sessionExpired",
      fields: {},
      sessionExpired: true,
    });
    received.splice(0);
  });
});

describe("dates saisies", () => {
  it("mois : MM/AAAA ↔ AAAA-MM, mois et années bornés", () => {
    assert.equal(parseMonth("03/2022"), "2022-03");
    assert.equal(parseMonth(" 3 / 2022 "), "2022-03");
    for (const invalid of ["13/2022", "00/2022", "2022-03", "03/22", "03/1899", "01/2101", ""]) {
      assert.equal(parseMonth(invalid), null, invalid);
    }
    assert.equal(formatMonth("2022-03"), "03/2022");
  });

  it("années : vide → null, 4 chiffres entre 1900 et 2100, sinon invalide", () => {
    assert.equal(parseYear(""), null);
    assert.equal(parseYear("2020"), 2020);
    for (const invalid of ["20", "20a0", "1899", "2101", "2020.5"]) {
      assert.equal(parseYear(invalid), undefined, invalid);
    }
  });
});

describe("formulaire d'expérience", () => {
  const valid = experienceFormFrom(EXPERIENCE);

  it("aller-retour API ↔ formulaire ↔ corps sans perte ; expérience actuelle sans date de fin", () => {
    assert.deepEqual(validateExperienceForm(valid), {});
    assert.equal(toExperienceInput(valid).endMonth, "2024-01");
    const current = { ...valid, isCurrent: true, endMonth: "01/2024" };
    assert.deepEqual(validateExperienceForm(current), {});
    assert.equal(toExperienceInput(current).endMonth, null);
    assert.deepEqual(toExperienceInput({ ...valid, companyName: "  ", description: " " }), {
      ...toExperienceInput(valid),
      companyName: null,
      description: null,
    });
  });

  it("validation : poste obligatoire, bornes, dates, fin exigée si non actuelle, fin ≥ début", () => {
    assert.deepEqual(validateExperienceForm(EMPTY_EXPERIENCE), {
      jobTitle: "sections.errors.required",
      startMonth: "sections.errors.required",
      endMonth: "sections.errors.endRequired",
    });
    const check = (patch: object) => validateExperienceForm({ ...valid, ...patch });
    assert.equal(check({ jobTitle: "x".repeat(121) }).jobTitle, "sections.errors.tooLong");
    assert.equal(check({ companyName: "A\u0007B" }).companyName, "sections.errors.textInvalid");
    assert.equal(check({ description: "x".repeat(2001) }).description, "sections.errors.tooLong");
    assert.equal(check({ description: "A\tB" }).description, "sections.errors.textInvalid");
    assert.deepEqual(check({ description: "Ligne 1\nLigne 2" }), {});
    assert.equal(check({ startMonth: "2022-03" }).startMonth, "sections.errors.monthInvalid");
    assert.equal(check({ endMonth: "02/2022" }).endMonth, "sections.errors.endBeforeStart");
    assert.deepEqual(check({ endMonth: "03/2022" }), {});
  });
});

describe("formulaire de formation", () => {
  const valid = educationFormFrom(EDUCATION);

  it("aller-retour ; le niveau n'est envoyé que pour un diplôme", () => {
    assert.deepEqual(validateEducationForm(valid), {});
    assert.equal(toEducationInput(valid).educationLevelId, ID);
    const certification = toEducationInput({ ...valid, kind: "CERTIFICATION" });
    assert.equal(certification.educationLevelId, null);
    assert.deepEqual(toEducationInput({ ...EMPTY_EDUCATION, title: " Titre " }), {
      kind: "DEGREE",
      title: "Titre",
      institution: null,
      educationLevelId: null,
      startYear: null,
      endYear: null,
    });
  });

  it("validation : intitulé obligatoire, bornes, années valides, fin ≥ début", () => {
    assert.deepEqual(validateEducationForm(EMPTY_EDUCATION), {
      title: "sections.errors.required",
    });
    const check = (patch: object) => validateEducationForm({ ...valid, ...patch });
    assert.equal(check({ title: "x".repeat(151) }).title, "sections.errors.tooLong");
    assert.equal(check({ institution: "x".repeat(151) }).institution, "sections.errors.tooLong");
    assert.equal(check({ startYear: "15" }).startYear, "sections.errors.yearInvalid");
    assert.equal(check({ endYear: "2014" }).endYear, "sections.errors.endBeforeStart");
    assert.deepEqual(check({ startYear: "", endYear: "2014" }), {});
  });
});

describe("erreurs de l'API → messages", () => {
  const problem = (
    status: number,
    code: string,
    errors: { path: string; code: string }[] = [],
  ): ApiError => ({
    kind: "http",
    status,
    problem: { type: "x", title: "x", status, code, errors },
  });

  it("validation serveur : erreurs sous les champs du formulaire concerné", () => {
    const view = describeSectionError(
      problem(400, "VALIDATION_FAILED", [
        { path: "jobTitle", code: "too_big" },
        { path: "endMonth", code: "custom" },
        { path: "startMonth", code: "invalid_format" },
        { path: "candidateId", code: "unrecognized_keys" },
      ]),
      ["jobTitle", "startMonth", "endMonth"],
    );
    assert.deepEqual(view, {
      key: "sections.errors.invalidForm",
      fields: {
        jobTitle: "sections.errors.tooLong",
        endMonth: "sections.errors.endBeforeStart",
        startMonth: "sections.errors.monthInvalid",
      },
      sessionExpired: false,
    });
  });

  it("référentiel inconnu ou inactif, doublon, limite, profil manquant, élément introuvable", () => {
    const key = (error: ApiError) => describeSectionError(error, ["educationLevelId"]).key;
    assert.equal(
      key(problem(400, "VALIDATION_FAILED", [{ path: "skillId", code: "unknown_or_inactive" }])),
      "sections.errors.referenceUnavailable",
    );
    assert.equal(
      key(problem(409, "CONFLICT", [{ path: "skillId", code: "already_added" }])),
      "sections.errors.alreadyAdded",
    );
    assert.equal(
      key(problem(409, "CONFLICT", [{ path: "", code: "limit_reached" }])),
      "sections.errors.limitReached",
    );
    assert.equal(
      key(problem(409, "CONFLICT", [{ path: "profile", code: "required" }])),
      "sections.errors.profileRequired",
    );
    assert.equal(key(problem(404, "NOT_FOUND")), "sections.errors.notFound");
    assert.equal(key(problem(500, "INTERNAL_ERROR")), "sections.errors.unexpected");
  });

  it("réseau, délai, configuration, réponse illisible", () => {
    assert.equal(
      describeSectionError({ kind: "network", message: "x" }).key,
      "sections.errors.network",
    );
    assert.equal(
      describeSectionError({ kind: "timeout", timeoutMs: 1 }).key,
      "sections.errors.timeout",
    );
    assert.equal(
      describeSectionError({ kind: "config", reason: "x" }).key,
      "sections.errors.config",
    );
    assert.equal(
      describeSectionError({ kind: "parse", status: 200 }).key,
      "sections.errors.unexpected",
    );
  });
});

describe("FR / AR / RTL", () => {
  it("toutes les clés d'erreur et les libellés des échelles existent dans le catalogue français", () => {
    const keys = new Set(flattenKeys(fr));
    const errors: SectionErrorKey[] = [
      "sections.errors.required",
      "sections.errors.tooLong",
      "sections.errors.textInvalid",
      "sections.errors.monthInvalid",
      "sections.errors.yearInvalid",
      "sections.errors.endRequired",
      "sections.errors.endBeforeStart",
      "sections.errors.referenceUnavailable",
      "sections.errors.alreadyAdded",
      "sections.errors.limitReached",
      "sections.errors.profileRequired",
      "sections.errors.notFound",
      "sections.errors.invalidForm",
      "sections.errors.sessionExpired",
      "sections.errors.network",
      "sections.errors.timeout",
      "sections.errors.config",
      "sections.errors.unexpected",
    ];
    for (const key of [
      ...errors,
      "sections.languages.levels.BASIC",
      "sections.languages.levels.INTERMEDIATE",
      "sections.languages.levels.FLUENT",
      "sections.languages.levels.NATIVE",
      "sections.educations.kinds.DEGREE",
      "sections.educations.kinds.CERTIFICATION",
      "sections.confirmDelete.title",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });

  it("libellés des référentiels : arabe en interface arabe (RTL), français sinon", () => {
    const level = EDUCATION.educationLevel ?? { labelFr: "", labelAr: "" };
    assert.equal(referentialLabel(level, "ar"), "مستوى تجريبي");
    assert.equal(referentialLabel(level, "fr"), "Niveau test");
    assert.equal(isRtlLanguage("ar"), true);
    assert.equal(isRtlLanguage("fr"), false);
  });

  it("recherche locale des langues : même normalisation que le serveur (3.A.2)", () => {
    assert.equal(normalizeSearch("Français"), "francais");
    assert.equal(normalizeSearch("Œuvre"), "oeuvre");
    assert.equal(normalizeSearch("الإنجليزيَّة"), "الانجليزيه");
    const items = [
      { id: "1", labelFr: "Langue test é", labelAr: "لغة تجريبية" },
      { id: "2", labelFr: "Autre", labelAr: "أخرى" },
    ];
    assert.deepEqual(
      filterReferentials(items, "LANGUE TEST E").map((i) => i.id),
      ["1"],
    );
    assert.deepEqual(
      filterReferentials(items, "تجريبيه").map((i) => i.id),
      ["1"],
    );
    assert.deepEqual(
      filterReferentials(items, "اخرى").map((i) => i.id),
      ["2"],
    );
    assert.deepEqual(
      filterReferentials(items, "  ").map((i) => i.id),
      ["1", "2"],
    );
  });
});

describe("proposition de compétence (ajout manuel contrôlé)", () => {
  const existing = (label: string, status: SkillProposal["status"]): SkillProposal => ({
    ...PROPOSAL,
    label,
    status,
  });

  it("saisie : espaces nettoyés ; clé de doublon = normalisation 3.A.2 (casse, accents, arabe)", () => {
    assert.equal(cleanProposalLabel("  Compétence   libre  "), "Compétence libre");
    assert.equal(proposalKey(" COMPÉTENCE   Libre "), "competence libre");
    assert.equal(proposalKey("مهارة إضافية"), proposalKey("مهاره اضافيه"));
  });

  it("validation locale : vide, trop court, trop long, contrôle, sans lettre, doublon en attente", () => {
    assert.equal(validateSkillProposal("   ", []), "sections.errors.required");
    assert.equal(validateSkillProposal("a", []), "sections.errors.proposalInvalid");
    assert.equal(validateSkillProposal("--", []), "sections.errors.proposalInvalid");
    assert.equal(validateSkillProposal("x".repeat(81), []), "sections.errors.tooLong");
    assert.equal(validateSkillProposal("a\tb", []), "sections.errors.textInvalid");
    assert.equal(validateSkillProposal("Compétence libre", []), undefined);
    const pending = [existing("Compétence libre", "PENDING")];
    assert.equal(
      validateSkillProposal(" compétence   LIBRE ", pending),
      "sections.errors.alreadyProposed",
    );
    // Une proposition refusée n'empêche pas d'en refaire une.
    assert.equal(
      validateSkillProposal("Compétence libre", [existing("Compétence libre", "REJECTED")]),
      undefined,
    );
  });

  it("création : POST du seul libellé (aucun identifiant de propriétaire), proposition renvoyée PENDING", async () => {
    const api = createSectionsApi(createApiClient({ baseUrl }));
    const created = await api.skillProposals.add(
      "jeton",
      cleanProposalLabel(" Compétence  libre "),
    );
    assert.equal(created.ok && created.data.proposal.status, "PENDING");
    await api.skillProposals.list("jeton");
    await api.skillProposals.remove("jeton", ID);
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "POST /v1/candidate/skill-proposals",
        "GET /v1/candidate/skill-proposals",
        `DELETE /v1/candidate/skill-proposals/${ID}`,
      ],
    );
    assert.deepEqual(calls[0]?.body, { label: "Compétence libre" });
    for (const key of OWNER_KEYS) {
      assert.equal(key in (calls[0]?.body as object), false, key);
    }
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
  });

  it("erreurs : doublon (409), déjà au catalogue, acceptée non retirable, libellé refusé, session expirée", async () => {
    const api = createSectionsApi(createApiClient({ baseUrl }));
    const duplicate = await api.skillProposals.add("jeton", "Doublon");
    assert.equal(duplicate.ok, false);
    assert.equal(
      !duplicate.ok && describeSectionError(duplicate.error, ["label"]).key,
      "sections.errors.alreadyProposed",
    );
    const conflict = (code: string): ApiError => ({
      kind: "http",
      status: 409,
      problem: {
        type: "x",
        title: "x",
        status: 409,
        code: "CONFLICT",
        errors: [{ path: "label", code }],
      },
    });
    assert.equal(describeSectionError(conflict("in_catalog")).key, "sections.errors.inCatalog");
    assert.equal(
      describeSectionError(conflict("not_withdrawable")).key,
      "sections.errors.notWithdrawable",
    );
    const invalid = describeSectionError(
      {
        kind: "http",
        status: 400,
        problem: {
          type: "x",
          title: "x",
          status: 400,
          code: "VALIDATION_FAILED",
          errors: [{ path: "label", code: "custom" }],
        },
      },
      ["label"],
    );
    assert.deepEqual(invalid.fields, { label: "sections.errors.proposalInvalid" });
    const expired = await api.skillProposals.list("expire");
    assert.equal(!expired.ok && describeSectionError(expired.error).sessionExpired, true);
    received.splice(0);
  });

  it("affichage : statut « en attente de validation », jamais présenté comme une compétence validée", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "sections.skills.propose",
      "sections.skills.proposalSent",
      "sections.skills.proposalsTitle",
      "sections.skills.proposalStatus.PENDING",
      "sections.skills.proposalStatus.APPROVED",
      "sections.skills.proposalStatus.REJECTED",
      "sections.errors.alreadyProposed",
      "sections.errors.inCatalog",
      "sections.errors.proposalInvalid",
      "sections.errors.notWithdrawable",
    ]) {
      assert.ok(keys.has(key), key);
    }
    assert.match(fr.sections.skills.proposalStatus.PENDING, /attente de validation/);
    assert.match(fr.sections.skills.proposalSent, /attente de validation/);
  });
});
