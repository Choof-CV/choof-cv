import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import {
  checkLogo,
  companyFormFromCompany,
  describeLogoUploadError,
  describeRecruiterError,
  needsCompany,
  toCompanyInput,
} from "./recruiter.ts";
import { type AppendFile, createRecruiterApi } from "./recruiterApi.ts";
import { isCompany, isCompanyResponse, isSavedCompanyResponse } from "./responses.ts";
import { type Company, VERIFICATION_STATUSES } from "./types.ts";

// Entreprise de TEST uniquement, au format de apps/api/src/recruiter/company.schemas.ts.
const REF = (id: string) => ({ id, code: `TEST_${id}`, labelFr: id, labelAr: id });
const COMPANY: Company = {
  id: "0b6f0f5e-1111-4222-8333-944455556666",
  name: "Entreprise test",
  sector: REF("sector"),
  city: { ...REF("city"), regionId: "region" },
  sizeRange: "SIZE_10_49",
  description: "Présentation test",
  websiteUrl: "https://example.com",
  socialUrls: ["https://example.com/page"],
  logo: null,
  verificationStatus: "PENDING",
  verificationReason: null,
  verifiedAt: null,
  representative: {
    firstName: "Prénom",
    lastName: "Test",
    jobTitle: "Fonction test",
    professionalEmail: "rh@example.com",
    professionalPhone: "+212612345678",
  },
  publication: { openOffers: 1, unverifiedMaxOpenOffers: 3 },
  createdAt: "2026-10-02T00:00:00.000Z",
  updatedAt: "2026-10-02T00:00:00.000Z",
};
const LOGO: PickedFile = { uri: "file:///l.png", name: "l.png", mimeType: "image/png", size: 1000 };
const appendBlob: AppendFile = (form, file) => {
  form.append("file", new Blob(["x"], { type: file.mimeType }), file.name);
};

// Serveur local de test (pas l'API réelle) : garde l'entreprise enregistrée, comme le ferait la base.
let stored: Company | null = null;
let override: { status: number; body: unknown } | null = null;
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    request.on("end", () => {
      const send = (status: number, body: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      if (override !== null) {
        send(override.status, override.body);
        return;
      }
      const key = `${request.method ?? ""} ${request.url ?? ""}`;
      if (key === "GET /v1/recruiter/company") {
        send(200, { company: stored });
        return;
      }
      if (key === "POST /v1/recruiter/company" || key === "PUT /v1/recruiter/company") {
        const input = JSON.parse(raw) as { name: string; description: string };
        stored = { ...COMPANY, name: input.name, description: input.description };
        send(key.startsWith("POST") ? 201 : 200, { company: stored });
        return;
      }
      response.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const api = () => createRecruiterApi(createApiClient({ baseUrl }), appendBlob);

describe("fiche entreprise : réponses de l'API contrôlées", () => {
  it("chaque statut de vérification de l'API est accepté ; un statut inconnu est refusé", () => {
    for (const verificationStatus of VERIFICATION_STATUSES) {
      assert.equal(isCompany({ ...COMPANY, verificationStatus }), true, verificationStatus);
    }
    assert.equal(isCompany({ ...COMPANY, verificationStatus: "APPROVED" }), false);
  });

  it("motif de la décision de l'administration (Lot 3.K) : texte ou null, champ obligatoire", () => {
    assert.equal(
      isCompany({ ...COMPANY, verificationStatus: "RESTRICTED", verificationReason: "Motif" }),
      true,
    );
    assert.equal(isCompany({ ...COMPANY, verificationReason: 3 }), false);
    const withoutReason: Record<string, unknown> = { ...COMPANY };
    delete withoutReason["verificationReason"];
    assert.equal(isCompany(withoutReason), false);
  });

  it("formes inattendues refusées (logo, plafond de publication, taille, représentant)", () => {
    assert.equal(
      isCompany({
        ...COMPANY,
        logo: { mimeType: "image/png", width: 1, height: 1, updatedAt: "x" },
      }),
      true,
    );
    assert.equal(isCompany({ ...COMPANY, logo: { mimeType: "image/png" } }), false);
    assert.equal(isCompany({ ...COMPANY, publication: { openOffers: 1 } }), false);
    assert.equal(isCompany({ ...COMPANY, sizeRange: "BIG" }), false);
    assert.equal(isCompany({ ...COMPANY, representative: null }), false);
    assert.equal(isCompanyResponse({ company: null }), true);
    assert.equal(isSavedCompanyResponse({ company: null }), false);
  });
});

describe("fiche entreprise : création, relecture, modification (serveur local de test)", () => {
  it("absente → créée → relue → modifiée → relue", async () => {
    stored = null;
    override = null;
    const absent = await api().company("jeton");
    assert.equal(absent.ok && absent.data.company, null);

    const form = { ...companyFormFromCompany(COMPANY), name: "Nom créé" };
    const created = await api().createCompany("jeton", toCompanyInput(form));
    assert.equal(created.ok && created.data.company.name, "Nom créé");
    const reread = await api().company("jeton");
    assert.equal(reread.ok && reread.data.company?.name, "Nom créé");
    // Statut réel renvoyé par l'API, jamais « vérifiée » par défaut.
    assert.equal(reread.ok && reread.data.company?.verificationStatus, "PENDING");

    await api().updateCompany("jeton", toCompanyInput({ ...form, description: "Modifiée" }));
    const again = await api().company("jeton");
    assert.equal(again.ok && again.data.company?.description, "Modifiée");
  });

  it("sauvegarde non confirmée (réponse inattendue) : erreur, jamais un succès affiché", async () => {
    override = { status: 200, body: { saved: true } };
    const saved = await api().updateCompany(
      "jeton",
      toCompanyInput(companyFormFromCompany(COMPANY)),
    );
    assert.deepEqual(!saved.ok && saved.error, { kind: "parse", status: 200 });
    override = { status: 200, body: { company: { ...COMPANY, verificationStatus: "OK" } } };
    assert.equal((await api().company("jeton")).ok, false);
    override = null;
  });

  it("logo : réponse contrôlée ; 413 → trop volumineux", async () => {
    override = { status: 200, body: { company: { ...COMPANY, logo: { mimeType: "image/png" } } } };
    const odd = await api().uploadLogo("jeton", LOGO);
    assert.equal(!odd.ok && odd.error.kind, "parse");
    override = {
      status: 413,
      body: { type: "x", title: "x", status: 413, code: "PAYLOAD_TOO_LARGE" },
    };
    const large = await api().uploadLogo("jeton", LOGO);
    assert.equal(
      !large.ok && describeLogoUploadError(large.error).key,
      "recruiter.errors.tooLarge",
    );
    override = null;
  });
});

describe("fiche entreprise : logo et erreurs", () => {
  it("logo contrôlé avant envoi : JPEG, PNG ou WebP, 5 Mo au plus", () => {
    assert.equal(checkLogo(LOGO), undefined);
    assert.equal(checkLogo({ ...LOGO, mimeType: "image/jpg" }), undefined);
    assert.equal(checkLogo({ ...LOGO, size: 6 * 1024 * 1024 }), "recruiter.errors.tooLarge");
    assert.equal(checkLogo({ ...LOGO, mimeType: "image/gif" }), "recruiter.errors.invalidImage");
    assert.equal(checkLogo({ ...LOGO, size: 0 }), "recruiter.errors.invalidImage");
  });

  it("envoi du logo interrompu (coupure réseau, délai dépassé)", () => {
    for (const error of [
      { kind: "network", message: "x" },
      { kind: "timeout", timeoutMs: 120_000 },
    ] satisfies ApiError[]) {
      assert.equal(describeLogoUploadError(error).key, "recruiter.errors.uploadInterrupted");
    }
  });

  it("codes de l'API → messages (401, 403, 404, 409, 415, 422, 429, 5xx)", () => {
    const http = (status: number, errors: { path: string; code: string }[] = []): ApiError => ({
      kind: "http",
      status,
      problem: { type: "x", title: "x", status, code: "X", errors },
    });
    const cases: [ApiError, string][] = [
      [http(401), "recruiter.errors.sessionExpired"],
      [http(403), "recruiter.errors.forbidden"],
      [http(403, [{ path: "company", code: "restricted" }]), "recruiter.errors.companyRestricted"],
      [http(404), "recruiter.errors.notFound"],
      [http(409, [{ path: "company", code: "company_exists" }]), "recruiter.errors.companyExists"],
      [http(409, [{ path: "company", code: "required" }]), "recruiter.errors.companyRequired"],
      [
        http(400, [{ path: "sectorId", code: "unknown_or_inactive" }]),
        "recruiter.errors.referenceUnavailable",
      ],
      [http(415), "recruiter.errors.invalidImage"],
      [http(422), "recruiter.errors.invalidImage"],
      [http(429), "recruiter.errors.tooManyRequests"],
      [http(500), "recruiter.errors.unavailable"],
      [http(503), "recruiter.errors.storageUnavailable"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeRecruiterError(error).key, key, JSON.stringify(error));
    }
  });

  it("fil des talents : seule l'absence d'entreprise oriente vers sa création", () => {
    assert.equal(needsCompany("recruiter.errors.companyRequired"), true);
    assert.equal(needsCompany("recruiter.errors.network"), false);
  });

  it("textes FR", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "recruiter.errors.uploadInterrupted",
      "recruiter.errors.pickerFailed",
      "recruiter.company.requiredNote",
      "recruiter.company.representativeNote",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
