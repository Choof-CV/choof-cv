import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import { isVideoCv, isVideoCvListResponse, isVideoCvSettingsResponse } from "./responses.ts";
import { VIDEO_CV_STATUSES, type VideoCv } from "./types.ts";
import {
  describeUploadError,
  describeVideoCvError,
  UPLOAD_RETRY_HINTS,
  uploadReceived,
} from "./videoCv.ts";
import { type AppendPart, createVideoCvApi } from "./videoCvApi.ts";

// Réponses de TEST uniquement, au format de apps/api/src/candidate-profile/candidate-video.schemas.ts.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const SKILL = { id: "s1", code: "TEST_SKILL", labelFr: "Compétence test", labelAr: "مهارة" };
const VIDEO_CV: VideoCv = {
  id: ID,
  status: "DRAFT",
  title: "Titre test",
  occupation: { id: "o1", code: "TEST_OCC", labelFr: "Métier test", labelAr: "مهنة" },
  skills: [SKILL],
  durationMs: 45_000,
  width: 1080,
  height: 1920,
  sizeBytes: 5_000_000,
  mimeType: "video/mp4",
  thumbnail: { mimeType: "image/jpeg", width: 540, height: 960 },
  refusalReason: null,
  moderationReason: null,
  missingForPublication: [],
  processedAt: "2026-09-30T09:00:00.000Z",
  publishedAt: null,
  archivedAt: null,
  createdAt: "2026-09-30T08:59:00.000Z",
  updatedAt: "2026-09-30T09:00:00.000Z",
};
const PICKED: PickedFile = { uri: "file:///v.mp4", name: "v.mp4", mimeType: "video/mp4", size: 10 };
const appendBlob: AppendPart = (form, field, file) => {
  form.append(field, new Blob(["x"], { type: file.mimeType }), file.name);
};

// Serveur local : la réponse de chaque route est réglée par test.
const routes = new Map<string, { status: number; body: string }>();
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      const route = routes.get(`${request.method ?? ""} ${request.url ?? ""}`);
      if (route === undefined) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(route.status, { "content-type": "application/json" });
      response.end(route.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const reply = (key: string, status: number, body: unknown) =>
  routes.set(key, { status, body: typeof body === "string" ? body : JSON.stringify(body) });
const api = () => createVideoCvApi(createApiClient({ baseUrl }), appendBlob);

describe("CV vidéo : statut et métadonnées lus exactement comme l'API les renvoie", () => {
  it("chaque statut du CDC est accepté ; un statut inconnu est refusé", () => {
    for (const status of VIDEO_CV_STATUSES) {
      assert.equal(isVideoCv({ ...VIDEO_CV, status }), true, status);
    }
    assert.equal(isVideoCv({ ...VIDEO_CV, status: "ONLINE" }), false);
  });

  it("forme inattendue refusée : miniature, motif de refus, conditions de publication, durée", () => {
    assert.equal(isVideoCv({ ...VIDEO_CV, thumbnail: null }), false);
    // Refus de la modération (Lot 3.K) : motif accepté, avec le texte de la décision.
    assert.equal(
      isVideoCv({ ...VIDEO_CV, refusalReason: "MODERATION", moderationReason: "Contenu inadapté" }),
      true,
    );
    assert.equal(isVideoCv({ ...VIDEO_CV, refusalReason: "OTHER" }), false);
    assert.equal(isVideoCv({ ...VIDEO_CV, moderationReason: 1 }), false);
    assert.equal(isVideoCv({ ...VIDEO_CV, refusalReason: "PROCESSING_FAILED" }), true);
    assert.equal(isVideoCv({ ...VIDEO_CV, missingForPublication: ["thumbnail"] }), false);
    assert.equal(isVideoCv({ ...VIDEO_CV, durationMs: "45000" }), false);
    assert.equal(isVideoCv({ ...VIDEO_CV, skills: [{ id: "s1" }] }), false);
    assert.equal(isVideoCvListResponse({ items: [] }), true);
    assert.equal(isVideoCvListResponse({}), false);
    assert.equal(
      isVideoCvSettingsResponse({ settings: { minDurationSeconds: 30, maxDurationSeconds: 90 } }),
      false,
    );
  });
});

describe("CV vidéo : appels contrôlés (serveur local de test, pas l'API réelle)", () => {
  it("publication : le statut renvoyé par l'API fait foi, jamais un succès supposé", async () => {
    const published = { ...VIDEO_CV, status: "PUBLISHED", publishedAt: "2026-10-03T10:00:00.000Z" };
    reply(`POST /v1/candidate/video-cvs/${ID}/publish`, 200, { videoCv: published });
    const ok = await api().publish("jeton", ID);
    assert.equal(ok.ok && ok.data.videoCv.status, "PUBLISHED");

    reply(`POST /v1/candidate/video-cvs/${ID}/publish`, 200, { ok: true });
    const odd = await api().publish("jeton", ID);
    assert.deepEqual(!odd.ok && odd.error, { kind: "parse", status: 200 });
  });

  it("envoi : réponse inattendue → erreur, la vidéo n'est pas considérée comme reçue", async () => {
    reply("POST /v1/candidate/video-cvs", 201, { videoCv: { id: ID } });
    const created = await api().create("jeton", PICKED, PICKED);
    assert.equal(!created.ok && created.error.kind, "parse");
  });

  it("liste et paramètres de forme inattendue → erreur (aucun plantage de l'écran)", async () => {
    reply("GET /v1/candidate/video-cvs", 200, { items: [{ ...VIDEO_CV, status: "ONLINE" }] });
    reply("GET /v1/candidate/video-cv-settings", 200, { settings: {} });
    assert.equal((await api().list("jeton")).ok, false);
    assert.equal((await api().settings("jeton")).ok, false);

    reply("GET /v1/candidate/video-cvs", 200, { items: [VIDEO_CV] });
    const list = await api().list("jeton");
    assert.equal(list.ok && list.data.items[0]?.title, "Titre test");
  });
});

describe("CV vidéo : erreurs d'envoi", () => {
  it("coupure réseau ou délai dépassé pendant l'envoi : « envoi interrompu »", () => {
    const network: ApiError = { kind: "network", message: "Network request failed" };
    const timeout: ApiError = { kind: "timeout", timeoutMs: 600_000 };
    assert.equal(describeUploadError(network).key, "videoCv.errors.uploadInterrupted");
    assert.equal(describeUploadError(timeout).key, "videoCv.errors.uploadInterrupted");
  });

  it("autres erreurs d'envoi : mêmes messages que les autres appels", () => {
    const http = (status: number, code?: string, path = "video"): ApiError => ({
      kind: "http",
      status,
      problem: {
        type: "urn:x",
        title: "x",
        status,
        code: "X",
        errors: code === undefined ? [] : [{ path, code }],
      },
    });
    assert.equal(describeUploadError(http(413)).key, "videoCv.errors.tooLarge");
    assert.equal(describeUploadError(http(415)).key, "videoCv.errors.unsupportedFormat");
    assert.equal(describeUploadError(http(422, "duration")).key, "videoCv.errors.duration");
    assert.equal(describeUploadError(http(422, "orientation")).key, "videoCv.errors.landscape");
    assert.deepEqual(describeUploadError(http(401)), {
      key: "videoCv.errors.sessionExpired",
      sessionExpired: true,
      retry: "signIn",
      uncertain: false,
    });
    assert.equal(
      describeUploadError({ kind: "parse", status: 201 }).key,
      "videoCv.errors.unexpected",
    );
  });

  it("chaque échec dit si la même vidéo peut être renvoyée, et si l'issue est inconnue", () => {
    const http = (status: number, code?: string): ApiError => ({
      kind: "http",
      status,
      problem: {
        type: "urn:x",
        title: "x",
        status,
        code: "X",
        errors: code === undefined ? [] : [{ path: "video", code }],
      },
    });
    const outcome = (error: ApiError) => {
      const view = describeUploadError(error);
      return [view.retry, view.uncertain];
    };
    // Coupure, délai, réponse illisible, 5xx : renvoyer la même vidéo, après relecture (elle a pu arriver).
    assert.deepEqual(outcome({ kind: "network", message: "x" }), ["same", true]);
    assert.deepEqual(outcome({ kind: "timeout", timeoutMs: 1 }), ["same", true]);
    assert.deepEqual(outcome({ kind: "parse", status: 201 }), ["same", true]);
    assert.deepEqual(outcome(http(500)), ["same", true]);
    assert.deepEqual(outcome(http(502)), ["same", true]);
    // Stockage indisponible : plus tard ; fichier refusé : une autre vidéo ; état changé : relire.
    assert.deepEqual(outcome(http(503)), ["later", false]);
    assert.deepEqual(outcome(http(413)), ["other", false]);
    assert.deepEqual(outcome(http(415)), ["other", false]);
    assert.deepEqual(outcome(http(422, "orientation")), ["other", false]);
    assert.deepEqual(outcome(http(409, "video_exists")), ["other", true]);
    assert.deepEqual(outcome(http(404)), ["other", true]);
    assert.deepEqual(outcome(http(401)), ["signIn", false]);
  });

  it("issue inconnue : la vidéo n'est tenue pour reçue que si l'API la montre (jamais « publiée »)", () => {
    const sent = { ...VIDEO_CV, status: "PROCESSING" as const, updatedAt: "2026-10-05T10:00:00Z" };
    // Création : rien avant, un CV vidéo après → reçue ; toujours rien → non reçue.
    assert.equal(uploadReceived(null, sent, null), true);
    assert.equal(uploadReceived(null, null, null), false);
    // Remplacement : reçu seulement si le même CV vidéo a changé depuis l'envoi.
    const before = { ...VIDEO_CV, status: "PUBLISHED" as const, updatedAt: "2026-10-01T00:00:00Z" };
    assert.equal(uploadReceived(before, sent, VIDEO_CV.id), true);
    assert.equal(uploadReceived(before, before, VIDEO_CV.id), false);
    assert.equal(uploadReceived(before, null, VIDEO_CV.id), false);
    assert.equal(uploadReceived(before, { ...sent, id: "autre" }, VIDEO_CV.id), false);
  });

  it("fil public : partage optionnel et contrôlé ; retrait par la modération et texte périmé expliqués", () => {
    const listing = {
      enabled: true,
      consentedAt: "2026-10-15T10:00:00Z",
      textVersion: "2026-10-15",
      blockedReason: null,
    };
    assert.equal(isVideoCv({ ...VIDEO_CV, publicListing: listing }), true);
    // API antérieure, sans fil public : la vidéo reste lisible.
    assert.equal(isVideoCv(VIDEO_CV), true);
    assert.equal(isVideoCv({ ...VIDEO_CV, publicListing: { ...listing, enabled: "oui" } }), false);
    assert.equal(isVideoCv({ ...VIDEO_CV, publicListing: null }), false);
    const conflict = (code: string): ApiError => ({
      kind: "http",
      status: 409,
      problem: {
        type: "urn:x",
        title: "x",
        status: 409,
        code: "CONFLICT",
        errors: [{ path: "enabled", code }],
      },
    });
    assert.equal(
      describeVideoCvError(conflict("public_listing_blocked")).key,
      "videoCv.errors.publicListingBlocked",
    );
    assert.equal(
      describeVideoCvError(conflict("text_version_outdated")).key,
      "videoCv.errors.publicListingOutdated",
    );
  });

  it("API indisponible : stockage (503) ou service (500, 502, 504)", () => {
    const status = (code: number): ApiError => ({ kind: "http", status: code });
    assert.equal(describeVideoCvError(status(503)).key, "videoCv.errors.storageUnavailable");
    for (const code of [500, 502, 504]) {
      assert.equal(describeVideoCvError(status(code)).key, "videoCv.errors.unavailable");
    }
  });

  it("textes FR des nouveaux messages", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "videoCv.errors.uploadInterrupted",
      "videoCv.errors.unavailable",
      "videoCv.errors.pickerFailed",
      "videoCv.uploadConfirmed",
      "videoCv.preview.resend",
      ...Object.values(UPLOAD_RETRY_HINTS),
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
