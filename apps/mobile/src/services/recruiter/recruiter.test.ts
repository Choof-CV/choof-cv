import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { ar } from "../../i18n/resources/ar.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import {
  companyFormFromCompany,
  describeRecruiterError,
  JOB_TRANSITION_ORDER,
  jobActions,
  jobFormFromJob,
  markRecruiterChanged,
  recruiterChangeVersion,
  type RecruiterErrorKey,
  toCompanyInput,
  toJobInput,
  transitionAllowed,
  validateCompanyForm,
  validateJobForm,
} from "./recruiter.ts";
import { type AppendFile, createRecruiterApi } from "./recruiterApi.ts";
import {
  COMPANY_SIZES,
  JOB_OFFER_STATUSES,
  RECRUITER_STATUSES,
  VERIFICATION_STATUSES,
} from "./types.ts";

// Réponses et fichiers de TEST uniquement.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const OTHER = "1c7a1f6e-2222-4333-8444-a55566667777";
const OWNER_KEYS = ["companyId", "recruiterId", "userId", "ownerId", "candidateId"];
const REF = { id: ID, code: "C", labelFr: "Réf", labelAr: "مرجع" };

const appendBlob: AppendFile = (form, file) => {
  form.append("file", new Blob([`contenu ${file.name}`], { type: file.mimeType }), file.name);
};
const logo: PickedFile = {
  uri: "file:///cache/logo.png",
  name: "logo.png",
  mimeType: "image/png",
  size: 10,
};

const received: {
  method: string;
  url: string;
  authorization?: string;
  body: string;
  type?: string;
}[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        url: request.url ?? "",
        authorization: request.headers.authorization,
        body: raw,
        type: request.headers["content-type"],
      });
      if (request.headers.authorization === "Bearer expire") {
        response.writeHead(401, { "content-type": "application/problem+json" });
        response.end(JSON.stringify({ type: "x", title: "x", status: 401, code: "UNAUTHORIZED" }));
        return;
      }
      if (request.method === "DELETE") {
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ items: [], nextCursor: null }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const companyForm = () => ({
  ...companyFormFromCompany(null),
  name: " Entreprise ",
  sector: REF,
  city: { ...REF, regionId: OTHER },
  description: " Présentation ",
  websiteUrl: "https://exemple.ma",
  socialUrls: "https://a.example\n\nhttps://a.example\nhttps://b.example",
  firstName: "Rita",
  lastName: "Recrute",
  jobTitle: "RH",
  professionalEmail: "rh@example.com",
  professionalPhone: "06 12 34 56 78",
});

describe("espace recruteur : client API", () => {
  it("routes, méthodes, jeton ; jamais d'identifiant d'entreprise ou de recruteur", async () => {
    const api = createRecruiterApi(createApiClient({ baseUrl }), appendBlob);
    const input = toCompanyInput(companyForm());
    const job = toJobInput({ ...jobFormFromJob(null), title: "Poste", description: "Texte" });
    await api.company("jeton");
    await api.createCompany("jeton", input);
    await api.updateCompany("jeton", input);
    await api.uploadLogo("jeton", logo);
    await api.removeLogo("jeton");
    await api.jobs("jeton", { status: "DRAFT", cursor: "c" });
    await api.createJob("jeton", job);
    await api.job("jeton", ID);
    await api.updateJob("jeton", ID, job);
    for (const transition of JOB_TRANSITION_ORDER) await api.transition("jeton", ID, transition);
    await api.duplicate("jeton", ID);
    await api.applications("jeton", ID, { status: "SENT" });
    await api.application("jeton", OTHER);
    await api.changeStatus("jeton", OTHER, "SHORTLISTED");
    await api.addNote("jeton", OTHER, "Bon profil");
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "GET /v1/recruiter/company",
        "POST /v1/recruiter/company",
        "PUT /v1/recruiter/company",
        "PUT /v1/recruiter/company/logo",
        "DELETE /v1/recruiter/company/logo",
        "GET /v1/recruiter/jobs?status=DRAFT&cursor=c&limit=20",
        "POST /v1/recruiter/jobs",
        `GET /v1/recruiter/jobs/${ID}`,
        `PUT /v1/recruiter/jobs/${ID}`,
        `POST /v1/recruiter/jobs/${ID}/publish`,
        `POST /v1/recruiter/jobs/${ID}/pause`,
        `POST /v1/recruiter/jobs/${ID}/resume`,
        `POST /v1/recruiter/jobs/${ID}/close`,
        `POST /v1/recruiter/jobs/${ID}/archive`,
        `POST /v1/recruiter/jobs/${ID}/duplicate`,
        `GET /v1/recruiter/jobs/${ID}/applications?status=SENT&limit=20`,
        `GET /v1/recruiter/applications/${OTHER}`,
        `POST /v1/recruiter/applications/${OTHER}/status`,
        `POST /v1/recruiter/applications/${OTHER}/notes`,
      ],
    );
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
    assert.deepEqual(JSON.parse(calls[17]?.body ?? "{}"), { status: "SHORTLISTED" });
    assert.deepEqual(JSON.parse(calls[18]?.body ?? "{}"), { body: "Bon profil" });
    // Logo : formulaire multipart avec le seul fichier.
    assert.match(calls[3]?.type ?? "", /^multipart\/form-data; boundary=/);
    assert.deepEqual(
      [...(calls[3]?.body ?? "").matchAll(/form-data; name="([^"]+)"/g)].map((match) => match[1]),
      ["file"],
    );
    for (const call of calls) {
      for (const key of OWNER_KEYS) assert.equal(call.body.includes(`"${key}"`), false, key);
    }
  });

  it("adresses des fichiers privés : lecture authentifiée par l'API", () => {
    const api = createRecruiterApi(createApiClient({ baseUrl }), appendBlob);
    assert.equal(
      api.mediaUrl(OTHER, "video"),
      `${baseUrl}/v1/recruiter/applications/${OTHER}/video`,
    );
    assert.equal(api.mediaUrl(OTHER, "cv"), `${baseUrl}/v1/recruiter/applications/${OTHER}/cv`);
    assert.equal(
      api.playbackUrl({ id: OTHER, video: { hasStream: true } }),
      `${baseUrl}/v1/recruiter/applications/${OTHER}/video/stream.m3u8`,
    );
    assert.equal(
      api.playbackUrl({ id: OTHER, video: {} }),
      `${baseUrl}/v1/recruiter/applications/${OTHER}/video`,
    );
    assert.equal(api.exportUrl(ID), `${baseUrl}/v1/recruiter/jobs/${ID}/applications/export`);
  });

  it("session expirée : message et retour à la connexion", async () => {
    const api = createRecruiterApi(createApiClient({ baseUrl }), appendBlob);
    const expired = await api.jobs("expire");
    assert.deepEqual(!expired.ok && describeRecruiterError(expired.error), {
      key: "recruiter.errors.sessionExpired",
      sessionExpired: true,
    });
    received.splice(0);
  });
});

describe("espace recruteur : règles de l'interface", () => {
  const http = (status: number, errors: { path: string; code: string }[] = []): ApiError => ({
    kind: "http",
    status,
    problem: { type: "x", title: "x", status, code: "X", errors },
  });

  it("erreurs de l'API → messages distincts", () => {
    const cases: [ApiError, RecruiterErrorKey][] = [
      [{ kind: "network", message: "x" }, "recruiter.errors.network"],
      [http(409, [{ path: "company", code: "required" }]), "recruiter.errors.companyRequired"],
      [http(409, [{ path: "company", code: "company_exists" }]), "recruiter.errors.companyExists"],
      [
        http(409, [{ path: "company", code: "publication_limit" }]),
        "recruiter.errors.publicationLimit",
      ],
      [
        http(409, [{ path: "company", code: "publication_limit_unconfigured" }]),
        "recruiter.errors.publicationLimitUnconfigured",
      ],
      [http(409, [{ path: "closesAt", code: "past" }]), "recruiter.errors.deadlinePassed"],
      [http(409, [{ path: "cityId", code: "required" }]), "recruiter.errors.incomplete"],
      [http(409, [{ path: "status", code: "invalid_status" }]), "recruiter.errors.invalidStatus"],
      [
        http(409, [{ path: "status", code: "invalid_transition" }]),
        "recruiter.errors.invalidTransition",
      ],
      [
        http(400, [{ path: "sectorId", code: "unknown_or_inactive" }]),
        "recruiter.errors.referenceUnavailable",
      ],
      [http(400), "recruiter.errors.invalidForm"],
      [http(404), "recruiter.errors.notFound"],
      [http(413), "recruiter.errors.tooLarge"],
      [http(415), "recruiter.errors.invalidImage"],
      [http(503), "recruiter.errors.storageUnavailable"],
    ];
    for (const [error, key] of cases) {
      assert.deepEqual(describeRecruiterError(error), { key, sessionExpired: false }, key);
    }
  });

  it("actions d'une offre selon son statut (mêmes règles que l'API)", () => {
    const allowed = (
      status: (typeof JOB_OFFER_STATUSES)[number],
      missing: ("city" | "occupation" | "contractType")[] = [],
    ) =>
      JOB_TRANSITION_ORDER.filter((transition) =>
        transitionAllowed({ status, missingForPublication: missing }, transition),
      );
    assert.deepEqual(allowed("DRAFT"), ["publish", "archive"]);
    assert.deepEqual(allowed("DRAFT", ["city"]), ["archive"]);
    assert.deepEqual(allowed("PUBLISHED"), ["pause", "close"]);
    assert.deepEqual(allowed("PAUSED"), ["resume", "close"]);
    assert.deepEqual(allowed("CLOSED"), ["archive"]);
    assert.deepEqual(allowed("ARCHIVED"), []);
    assert.equal(jobActions({ status: "CLOSED", missingForPublication: [] }).canEdit, false);
    assert.equal(jobActions({ status: "PAUSED", missingForPublication: [] }).canEdit, true);
  });

  it("fiche entreprise : champs obligatoires, https, courriel, téléphone ; valeurs envoyées", () => {
    assert.deepEqual(Object.keys(validateCompanyForm(companyFormFromCompany(null))).sort(), [
      "city",
      "description",
      "firstName",
      "jobTitle",
      "lastName",
      "name",
      "professionalEmail",
      "professionalPhone",
      "sector",
    ]);
    assert.deepEqual(validateCompanyForm(companyForm()), {});
    assert.deepEqual(
      validateCompanyForm({ ...companyForm(), websiteUrl: "http://a", professionalPhone: "12" }),
      { websiteUrl: "recruiter.form.httpsUrl", professionalPhone: "recruiter.form.phone" },
    );
    assert.deepEqual(toCompanyInput(companyForm()), {
      name: "Entreprise",
      sectorId: ID,
      cityId: ID,
      sizeRange: null,
      description: "Présentation",
      websiteUrl: "https://exemple.ma",
      socialUrls: ["https://a.example", "https://b.example"],
      representative: {
        firstName: "Rita",
        lastName: "Recrute",
        jobTitle: "RH",
        professionalEmail: "rh@example.com",
        professionalPhone: "0612345678",
      },
    });
  });

  it("offre : intitulé et description exigés, expérience 0 à 50, date limite valide et future", () => {
    const empty = jobFormFromJob(null);
    assert.deepEqual(validateJobForm(empty, "2026-10-01"), {
      title: "recruiter.form.required",
      description: "recruiter.form.required",
    });
    const form = { ...empty, title: "Poste", description: "Texte" };
    assert.deepEqual(validateJobForm({ ...form, experience: "51" }, "2026-10-01"), {
      experience: "recruiter.form.experience",
    });
    assert.deepEqual(validateJobForm({ ...form, closesAt: "2026-02-30" }, "2026-10-01"), {
      closesAt: "recruiter.form.date",
    });
    assert.deepEqual(validateJobForm({ ...form, closesAt: "2026-09-30" }, "2026-10-01"), {
      closesAt: "recruiter.form.pastDate",
    });
    const input = toJobInput({
      ...form,
      experience: "0",
      closesAt: "2026-10-15",
      skills: [{ skill: REF, required: true }],
      languages: [{ language: { ...REF, id: OTHER }, minLevel: "FLUENT", required: false }],
    });
    assert.equal(input.minExperienceYears, 0);
    assert.equal(input.closesAt, new Date("2026-10-15T23:59:59").toISOString());
    assert.deepEqual(input.skills, [{ skillId: ID, required: true }]);
    assert.deepEqual(input.languages, [{ languageId: OTHER, minLevel: "FLUENT", required: false }]);
    assert.equal(toJobInput(form).missions, null);
  });

  it("changements signalés entre écrans ; statuts permis à l'entreprise", () => {
    const before = recruiterChangeVersion();
    markRecruiterChanged();
    assert.equal(recruiterChangeVersion(), before + 1);
    assert.deepEqual(
      [...RECRUITER_STATUSES],
      ["VIEWED", "SHORTLISTED", "INTERVIEW", "HIRED", "REJECTED"],
    );
  });

  it("textes FR complets (statuts, tailles, vérification, actions) ; catalogue AR complet", () => {
    const keys = new Set(flattenKeys(fr));
    for (const status of JOB_OFFER_STATUSES)
      assert.ok(keys.has(`recruiter.jobs.status.${status}`), status);
    for (const size of COMPANY_SIZES) assert.ok(keys.has(`recruiter.company.sizes.${size}`), size);
    for (const status of VERIFICATION_STATUSES) {
      assert.ok(keys.has(`recruiter.company.verification.${status}`), status);
    }
    for (const status of RECRUITER_STATUSES) {
      assert.ok(keys.has(`recruiter.application.actions.${status}`), status);
    }
    for (const transition of JOB_TRANSITION_ORDER) {
      assert.ok(keys.has(`recruiter.job.actions.${transition}`), transition);
      assert.ok(keys.has(`recruiter.job.confirm.${transition}`), transition);
    }
    assert.deepEqual(flattenKeys(ar.recruiter), flattenKeys(fr.recruiter));
  });
});
