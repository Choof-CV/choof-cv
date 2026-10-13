import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { LEGAL_DOCUMENTS_VERSION } from "../../src/auth/auth.constants.js";
import { hashPassword } from "../../src/auth/credentials.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";

// Lot 10.B — consentement lié à la version publiée des textes légaux, sur API + PostgreSQL 18.6 JETABLE.
// Titres et textes de TEST uniquement : les textes juridiques réels sont à fournir par Choof CV.

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

type Json = Record<string, unknown>;
interface Consent {
  consentType: string;
  documentVersion: string;
  documentLanguage: string | null;
  acceptedAt: string;
  document: { id: string; version: number; publishedAt: string; bodySha256: string } | null;
}
const PASSWORD = "mot-de-passe-test";
const LEGAL = ["TERMS", "PRIVACY", "DATA_PROCESSING"] as const;

describe("Lot 10.B — consentement et version publiée des textes légaux", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  let adminToken = "";
  let adminId = "";

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const admin = (method: "get" | "put", path: string) =>
    request(server())[method](`/v1/${path}`).set("Authorization", `Bearer ${adminToken}`);
  const signUp = async (identifier: string, language?: "fr" | "ar"): Promise<string> => {
    const displayed = await request(server())
      .get(`/v1/auth/consent-documents?language=${language ?? "fr"}`)
      .expect(200);
    const consentDocuments = Object.fromEntries(
      LEGAL.map((kind) => [
        kind,
        (displayed.body.items as { kind: string; id: string }[]).find((page) => page.kind === kind)
          ?.id ?? null,
      ]),
    );
    await request(server())
      .post("/v1/auth/register")
      .send({
        role: "CANDIDATE",
        identifier,
        password: PASSWORD,
        consents: { terms: true, privacy: true, dataProcessing: true },
        consentDocuments,
        ...(language === undefined ? {} : { language }),
      })
      .expect(202);
    const code = sender.sent.findLast((m) => m.to === identifier)?.code ?? "";
    const verified = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code })
      .expect(200);
    return verified.body.user.id as string;
  };
  const consentsOf = async (userId: string) =>
    (
      (await admin("get", `admin/content/consents/${userId}`).expect(200)).body as {
        items: Consent[];
      }
    ).items;
  const publish = (kind: string, language: "fr" | "ar", title: string, published = true) =>
    admin("put", `admin/content/pages/${kind}/${language}`)
      .send({ title, body: `Texte de test : ${title}.`, published })
      .expect(200);

  beforeAll(async () => {
    postgres = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    app = await createTestApp({
      config: testConfig({
        database: {
          host: postgres.getHost(),
          port: postgres.getPort(),
          database: postgres.getDatabase(),
          user: postgres.getUsername(),
          password: postgres.getPassword(),
        },
      }),
      overrides: [{ token: VERIFICATION_SENDER, value: sender }],
    });
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ('ADMIN', 'admin.lot10b@example.com', $1, 'ACTIVE', now()) RETURNING id`,
      [await hashPassword(PASSWORD)],
    );
    adminId = rows[0]?.id ?? "";
    const login = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "admin.lot10b@example.com", password: PASSWORD })
      .expect(200);
    adminToken = login.body.session.token as string;
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await postgres?.stop();
  });

  it("aucun texte publié : version provisoire, sans document lié (situation actuelle)", async () => {
    const userId = await signUp("provisoire.lot10b@example.com");
    const consents = await consentsOf(userId);
    expect(consents.map((c) => c.consentType).sort()).toEqual([...LEGAL].sort());
    for (const consent of consents) {
      expect(consent).toMatchObject({
        documentVersion: LEGAL_DOCUMENTS_VERSION,
        documentLanguage: null,
        document: null,
      });
      expect(Date.parse(consent.acceptedAt)).not.toBeNaN();
    }
  });

  it("textes publiés : chaque consentement désigne la version en vigueur, figée, de son propre document", async () => {
    for (const kind of LEGAL) await publish(kind, "fr", `${kind} v1`);
    await publish("TERMS", "fr", "TERMS v2");
    const userId = await signUp("publie.lot10b@example.com");

    const consents = await consentsOf(userId);
    const byType = Object.fromEntries(consents.map((c) => [c.consentType, c]));
    expect(byType["TERMS"]).toMatchObject({
      documentVersion: "fr-v2",
      documentLanguage: "fr",
      document: { version: 2 },
    });
    expect(byType["PRIVACY"]).toMatchObject({ documentVersion: "fr-v1", document: { version: 1 } });
    expect(byType["DATA_PROCESSING"]).toMatchObject({ documentVersion: "fr-v1" });

    // Le texte exact accepté reste lisible, avec son empreinte, même après une nouvelle version.
    const termsId = byType["TERMS"]?.document?.id ?? "";
    await publish("TERMS", "fr", "TERMS v3");
    const accepted = (await admin("get", `admin/content/versions/${termsId}`).expect(200)).body
      .version as Json;
    expect(accepted).toMatchObject({
      kind: "TERMS",
      language: "fr",
      version: 2,
      title: "TERMS v2",
      body: "Texte de test : TERMS v2.",
      acceptedCount: 1,
    });
    expect(accepted["bodySha256"]).toMatch(/^[0-9a-f]{64}$/);
    const { rows } = await sql().query<{ author: string }>(
      "SELECT published_by_user_id AS author FROM content_page_versions WHERE id = $1",
      [termsId],
    );
    expect(rows[0]?.author).toBe(adminId);

    const list = (await admin("get", "admin/content/versions?kind=TERMS").expect(200)).body
      .items as Json[];
    expect(list.map((item) => item["version"])).toEqual([3, 2, 1]);

    // Copie des données de l'utilisateur (§11) : version, langue et empreinte du document accepté.
    const rowsExport = await sql().query<{ document_version: string; document_sha256: string }>(
      `SELECT c.document_version, v.body_sha256 AS document_sha256
       FROM user_consents c JOIN content_page_versions v ON v.id = c.content_page_version_id
       WHERE c.user_id = $1 AND c.consent_type = 'TERMS'`,
      [userId],
    );
    expect(rowsExport.rows[0]?.document_version).toBe("fr-v2");
  });

  it("langue de l'inscription : version arabe si publiée, sinon repli sur le français", async () => {
    await publish("PRIVACY", "ar", "PRIVACY ar v1");
    const userId = await signUp("arabe.lot10b@example.com", "ar");
    const byType = Object.fromEntries((await consentsOf(userId)).map((c) => [c.consentType, c]));
    expect(byType["PRIVACY"]).toMatchObject({ documentVersion: "ar-v1", documentLanguage: "ar" });
    expect(byType["TERMS"]).toMatchObject({ documentVersion: "fr-v3", documentLanguage: "fr" });
  });

  it("page retirée (brouillon) : plus de version en vigueur, version provisoire à l'inscription", async () => {
    await publish("DATA_PROCESSING", "fr", "DATA_PROCESSING brouillon", false);
    const userId = await signUp("retire.lot10b@example.com");
    const byType = Object.fromEntries((await consentsOf(userId)).map((c) => [c.consentType, c]));
    expect(byType["DATA_PROCESSING"]).toMatchObject({
      documentVersion: LEGAL_DOCUMENTS_VERSION,
      document: null,
    });
  });

  it("publication entre affichage et acceptation : conserve le texte affiché ; omission et mauvais type refusés sans créer de compte", async () => {
    await publish("DATA_PROCESSING", "fr", "DATA_PROCESSING test race");
    const shown = await request(server()).get("/v1/auth/consent-documents?language=fr").expect(200);
    expect(shown.headers["cache-control"]).toBe("no-store");
    const documents = Object.fromEntries(
      (shown.body.items as { kind: string; id: string }[]).map((page) => [page.kind, page.id]),
    );
    const terms = (
      shown.body.items as { kind: string; id: string; version: number; body: string }[]
    ).find((page) => page.kind === "TERMS");
    if (!terms) throw new Error("displayed terms missing");
    await publish("TERMS", "fr", "TERMS replacement during reading");
    const input = {
      role: "CANDIDATE",
      identifier: "displayed-version@example.com",
      password: PASSWORD,
      consents: { terms: true, privacy: true, dataProcessing: true },
      consentDocuments: documents,
    };
    await request(server()).post("/v1/auth/register").send(input).expect(202);
    const { rows } = await sql().query<{ id: string }>("SELECT id FROM users WHERE email = $1", [
      input.identifier,
    ]);
    const user = rows[0];
    if (!user) throw new Error("registered user missing");
    const accepted = (await consentsOf(user.id)).find((item) => item.consentType === "TERMS");
    if (!accepted) throw new Error("terms consent missing");
    expect(accepted.document).toMatchObject({ id: terms.id, version: terms.version });
    expect(
      (await admin("get", `admin/content/versions/${terms.id}`).expect(200)).body.version.body,
    ).toBe(terms.body);
    for (const consentDocuments of [
      undefined,
      { ...documents, TERMS: documents["PRIVACY"] },
      { ...documents, TERMS: "00000000-0000-4000-8000-000000000000" },
    ]) {
      await request(server())
        .post("/v1/auth/register")
        .send({ ...input, identifier: "rejected-version@example.com", consentDocuments })
        .expect(409);
      expect(
        (await sql().query("SELECT 1 FROM users WHERE email = 'rejected-version@example.com'"))
          .rowCount,
      ).toBe(0);
    }
  });

  it("la base garantit la preuve : version figée, type du document, langue", async () => {
    const { rows } = await sql().query<{ id: string }>(
      "SELECT id FROM content_page_versions WHERE kind = 'PRIVACY' LIMIT 1",
    );
    const privacyId = rows[0]?.id ?? "";
    await expectViolation(
      sql().query("UPDATE content_page_versions SET body = 'modifié' WHERE id = $1", [privacyId]),
      SQLSTATE.check,
    );
    await expectViolation(
      sql().query("DELETE FROM content_page_versions WHERE id = $1", [privacyId]),
      SQLSTATE.check,
    );
    // Un consentement aux conditions ne peut pas désigner la politique de confidentialité.
    await expectViolation(
      sql().query(
        `INSERT INTO user_consents (user_id, consent_type, document_version, document_language,
           content_page_version_id) VALUES ($1, 'TERMS', 'x-v1', 'fr', $2)`,
        [adminId, privacyId],
      ),
      SQLSTATE.foreignKey,
    );
    await expectViolation(
      sql().query(
        `INSERT INTO user_consents (user_id, consent_type, document_version, content_page_version_id)
         VALUES ($1, 'PRIVACY', 'x-v1', $2)`,
        [adminId, privacyId],
      ),
      SQLSTATE.check,
    );
  });

  it("accès : administration seulement ; compte ou version inconnus : 404", async () => {
    const candidate = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "provisoire.lot10b@example.com", password: PASSWORD })
      .expect(200);
    await request(server())
      .get("/v1/admin/content/versions")
      .set("Authorization", `Bearer ${candidate.body.session.token as string}`)
      .expect(403);
    await request(server()).get("/v1/admin/content/versions").expect(401);
    await admin("get", "admin/content/consents/00000000-0000-4000-8000-000000000000").expect(404);
    await admin("get", "admin/content/versions/00000000-0000-4000-8000-000000000000").expect(404);
  });
});
