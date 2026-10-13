import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { describeJobsError } from "../jobs/jobs.ts";
import { type CompanySpace, createCompanySpaceApi, isCompanySpace } from "./companySpace.ts";

// Réponses de TEST uniquement, au format de apps/api/src/company-space/company-space.schemas.ts.
const REF = (id: string) => ({ id, code: `TEST_${id}`, labelFr: id, labelAr: id });
const COMPANY: CompanySpace = {
  id: "co",
  name: "Entreprise test",
  sector: REF("it"),
  city: { ...REF("casa"), regionId: "r1" },
  sizeRange: "SIZE_10_49",
  description: "Présentation.",
  websiteUrl: "https://example.com",
  socialUrls: [],
  verified: true,
  logo: null,
  jobs: {
    total: 1,
    items: [
      {
        id: "j1",
        title: "Offre test",
        company: { id: "co", name: "Entreprise test" },
        city: null,
        contractType: null,
        minExperienceYears: null,
        remotePossible: false,
        requiresMobility: false,
        publishedAt: "2026-10-01T00:00:00.000Z",
        closesAt: null,
        availability: "OPEN",
        isFavorite: false,
        application: null,
      },
    ],
  },
  speedMeetings: {
    total: 1,
    items: [
      {
        id: "m1",
        status: "PUBLISHED",
        title: "Recrutement express",
        urgent: true,
        mode: "REMOTE",
        access: "PUBLIC",
        city: { ...REF("casa"), regionId: "r1" },
        date: "2027-01-15",
        startTime: "10:00",
        endTime: "11:00",
        startsAt: "2027-01-15T09:00:00.000Z",
        places: 6,
        placesLeft: 4,
      },
    ],
  },
};

let reply: { status: number; body: unknown } = { status: 200, body: {} };
const received: string[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      received.push(
        `${request.method ?? ""} ${request.url ?? ""} ${request.headers.authorization ?? ""}`,
      );
      response.writeHead(reply.status, { "content-type": "application/json" });
      response.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("espace de l'entreprise (candidat) : réponses contrôlées", () => {
  it("fiche publique, offres ouvertes, Speed Meetings à venir ; formes inattendues refusées", () => {
    assert.equal(isCompanySpace(COMPANY), true);
    assert.equal(isCompanySpace({ ...COMPANY, verified: "oui" }), false);
    assert.equal(isCompanySpace({ ...COMPANY, sizeRange: "BIG" }), false);
    assert.equal(isCompanySpace({ ...COMPANY, jobs: { total: 1 } }), false);
    assert.equal(
      isCompanySpace({
        ...COMPANY,
        speedMeetings: { total: 1, items: [{ ...COMPANY.speedMeetings.items[0], status: "OPEN" }] },
      }),
      false,
    );
  });

  it("client : jeton de la session ; logo versionné ; 404 → introuvable ; 2xx inattendu → parse", async () => {
    const api = createCompanySpaceApi(createApiClient({ baseUrl }));
    received.splice(0);
    reply = { status: 200, body: { company: COMPANY } };
    const ok = await api.get("jeton", "co");
    assert.equal(ok.ok && ok.data.company.speedMeetings.total, 1);
    assert.deepEqual(received, ["GET /v1/candidate/companies/co Bearer jeton"]);
    assert.equal(api.logoUrl(COMPANY), null);
    assert.equal(
      api.logoUrl({
        ...COMPANY,
        logo: { mimeType: "image/png", width: 1, height: 1, updatedAt: "2026-10-05" },
      }),
      `${baseUrl}/v1/candidate/companies/co/logo?v=2026-10-05`,
    );
    reply = { status: 404, body: { type: "x", title: "x", status: 404, code: "NOT_FOUND" } };
    const missing = await api.get("jeton", "co");
    assert.equal(
      !missing.ok && describeJobsError(missing.error as ApiError).key,
      "jobs.errors.notFound",
    );
    reply = { status: 200, body: { company: { ...COMPANY, name: null } } };
    const odd = await api.get("jeton", "co");
    assert.deepEqual(!odd.ok && odd.error, { kind: "parse", status: 200 });
  });

  it("textes FR de l'espace et du lien depuis l'offre et l'événement", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "companySpace.open",
      "companySpace.verified",
      "companySpace.notVerified",
      "companySpace.jobs",
      "companySpace.speedMeetings",
      "navigation.companySpace",
      "speedMeetings.status.REMOVED",
      "speedMeetings.recruiter.removedReason",
      "speedMeetings.recruiter.more",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
