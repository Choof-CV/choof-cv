import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { withCameraPermission } from "../candidateMedia/media.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import { VIDEO_GUIDE_STEPS, VIDEO_CV_STATUSES, type PickedVideo, type VideoCv } from "./types.ts";
import {
  checkVideo,
  currentVideoCv,
  describeVideoCvError,
  formatDuration,
  pickVideoOutcome,
  shouldPoll,
  type VideoCvErrorKey,
  videoCvActions,
} from "./videoCv.ts";
import { type AppendPart, createVideoCvApi, VIDEO_UPLOAD_TIMEOUT_MS } from "./videoCvApi.ts";

// Réponses et fichiers de TEST uniquement.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const OWNER_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];
const SETTINGS = {
  minDurationSeconds: 30,
  maxDurationSeconds: 90,
  maxSizeBytes: 100 * 1024 * 1024,
};
const VIDEO_CV: VideoCv = {
  id: ID,
  status: "DRAFT",
  title: null,
  occupation: null,
  skills: [],
  durationMs: 45_000,
  width: 1080,
  height: 1920,
  sizeBytes: 5_000_000,
  mimeType: "video/mp4",
  thumbnail: { mimeType: "image/jpeg", width: 540, height: 960 },
  refusalReason: null,
  moderationReason: null,
  missingForPublication: ["title", "occupation", "skills"],
  processedAt: "2026-09-30T09:00:00.000Z",
  publishedAt: null,
  archivedAt: null,
  createdAt: "2026-09-30T08:59:00.000Z",
  updatedAt: "2026-09-30T09:00:00.000Z",
};
const video = (patch: Partial<PickedVideo> = {}): PickedVideo => ({
  uri: "file:///cache/video.mov",
  name: "video.mov",
  mimeType: "video/quicktime",
  size: 8_000_000,
  durationMs: 45_000,
  width: 1080,
  height: 1920,
  ...patch,
});
const thumbnail: PickedFile = {
  uri: "file:///cache/t.jpg",
  name: "miniature.jpg",
  mimeType: "image/jpeg",
  size: null,
};

/** Tests Node : chaque fichier est un Blob (React Native envoie `{ uri, name, type }`). */
const appendBlob: AppendPart = (form, field, file) => {
  form.append(field, new Blob([`contenu ${file.name}`], { type: file.mimeType }), file.name);
};

const received: {
  method: string;
  url: string;
  authorization?: string;
  contentType?: string;
  body: string;
}[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString("latin1")));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        url: request.url ?? "",
        authorization: request.headers.authorization,
        contentType: request.headers["content-type"],
        body: raw,
      });
      const json = (status: number, body: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      if (request.headers.authorization === "Bearer expire") {
        response.writeHead(401, { "content-type": "application/problem+json" });
        response.end(JSON.stringify({ type: "x", title: "x", status: 401, code: "UNAUTHORIZED" }));
        return;
      }
      const url = request.url ?? "";
      if (url === "/v1/candidate/video-cv-settings") return json(200, { settings: SETTINGS });
      if (request.method === "GET" && url === "/v1/candidate/video-cvs")
        return json(200, { items: [VIDEO_CV] });
      if (request.method === "DELETE") {
        response.writeHead(204);
        response.end();
        return;
      }
      return json(request.method === "POST" && url === "/v1/candidate/video-cvs" ? 201 : 200, {
        videoCv: { ...VIDEO_CV, status: "PROCESSING" },
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("CV vidéo : client API (/v1/candidate/video-cvs)", () => {
  it("paramètres, liste, envoi (POST), recommencer (PUT), métadonnées, publication, archivage, suppression", async () => {
    const api = createVideoCvApi(createApiClient({ baseUrl }), appendBlob);
    const settings = await api.settings("jeton");
    assert.deepEqual(settings.ok && settings.data.settings, SETTINGS);
    await api.list("jeton");
    const created = await api.create("jeton", video(), thumbnail);
    assert.equal(created.ok && created.data.videoCv.status, "PROCESSING");
    await api.replaceMedia("jeton", ID, video(), thumbnail);
    await api.updateMetadata("jeton", ID, {
      title: "Présentation",
      occupationId: ID,
      skillIds: [ID],
    });
    await api.updateSubtitles("jeton", ID, {
      language: "ar",
      cues: [{ startMs: 0, endMs: 2000, text: "مرحبا" }],
    });
    await api.publish("jeton", ID);
    await api.archive("jeton", ID);
    const removed = await api.remove("jeton", ID);
    assert.equal(removed.ok && removed.status, 204);
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "GET /v1/candidate/video-cv-settings",
        "GET /v1/candidate/video-cvs",
        "POST /v1/candidate/video-cvs",
        `PUT /v1/candidate/video-cvs/${ID}/media`,
        `PUT /v1/candidate/video-cvs/${ID}/metadata`,
        `PUT /v1/candidate/video-cvs/${ID}/subtitles`,
        `POST /v1/candidate/video-cvs/${ID}/publish`,
        `POST /v1/candidate/video-cvs/${ID}/archive`,
        `DELETE /v1/candidate/video-cvs/${ID}`,
      ],
    );
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
    assert.deepEqual(JSON.parse(Buffer.from(calls[4]?.body ?? "{}", "latin1").toString("utf8")), {
      title: "Présentation",
      occupationId: ID,
      skillIds: [ID],
    });
    assert.deepEqual(JSON.parse(Buffer.from(calls[5]?.body ?? "{}", "latin1").toString("utf8")), {
      language: "ar",
      cues: [{ startMs: 0, endMs: 2000, text: "مرحبا" }],
    });
  });

  it("envoi multipart : uniquement la vidéo et sa miniature, aucun identifiant de propriétaire", async () => {
    const api = createVideoCvApi(createApiClient({ baseUrl }), appendBlob);
    await api.create("jeton", video(), thumbnail);
    await api.replaceMedia(
      "jeton",
      ID,
      video({ name: "autre.mp4", mimeType: "video/mp4" }),
      thumbnail,
    );
    await api.updateMetadata("jeton", ID, { title: null, occupationId: null, skillIds: [] });
    const calls = received.splice(0);
    for (const call of calls.slice(0, 2)) {
      assert.match(call.contentType ?? "", /^multipart\/form-data; boundary=/);
      const fields = [...call.body.matchAll(/form-data; name="([^"]+)"/g)].map((match) => match[1]);
      assert.deepEqual(fields, ["video", "thumbnail"]);
    }
    for (const call of calls) {
      for (const key of OWNER_KEYS) assert.equal(call.body.includes(key), false, key);
    }
    assert.ok(VIDEO_UPLOAD_TIMEOUT_MS >= 5 * 60_000);
  });

  it("lecture privée : adresses authentifiées, versionnées par la date de mise à jour", () => {
    const api = createVideoCvApi(createApiClient({ baseUrl }), appendBlob);
    const version = encodeURIComponent(VIDEO_CV.updatedAt);
    assert.equal(
      api.videoUrl(VIDEO_CV),
      `${baseUrl}/v1/candidate/video-cvs/${ID}/video?v=${version}`,
    );
    assert.equal(
      api.thumbnailUrl(VIDEO_CV),
      `${baseUrl}/v1/candidate/video-cvs/${ID}/thumbnail?v=${version}`,
    );
    // Streaming adaptatif (HLS) quand le serveur l'a produit.
    assert.equal(
      api.videoUrl({ ...VIDEO_CV, hasStream: true }),
      `${baseUrl}/v1/candidate/video-cvs/${ID}/video/stream.m3u8?v=${version}`,
    );
  });

  it("session expirée : message et retour à la connexion", async () => {
    const api = createVideoCvApi(createApiClient({ baseUrl }), appendBlob);
    const expired = await api.list("expire");
    assert.deepEqual(!expired.ok && describeVideoCvError(expired.error), {
      key: "videoCv.errors.sessionExpired",
      sessionExpired: true,
    });
    received.splice(0);
  });
});

describe("CV vidéo : règles de l'interface", () => {
  it("contrôles avant envoi : durée réglée par l'administration, taille, type, fichier vide", () => {
    assert.equal(checkVideo(video(), SETTINGS), undefined);
    assert.equal(checkVideo(video({ durationMs: 20_000 }), SETTINGS), "videoCv.errors.tooShort");
    assert.equal(checkVideo(video({ durationMs: 90_800 }), SETTINGS), undefined);
    assert.equal(checkVideo(video({ durationMs: 95_000 }), SETTINGS), "videoCv.errors.tooLong");
    assert.equal(
      checkVideo(video({ durationMs: 20_000 }), { ...SETTINGS, minDurationSeconds: 15 }),
      undefined,
    );
    assert.equal(
      checkVideo(video({ size: 200 * 1024 * 1024 }), SETTINGS),
      "videoCv.errors.tooLarge",
    );
    assert.equal(checkVideo(video({ size: 0 }), SETTINGS), "videoCv.errors.empty");
    assert.equal(
      checkVideo(video({ name: "film.avi", mimeType: "video/x-msvideo" }), SETTINGS),
      "videoCv.errors.unsupportedFormat",
    );
    for (const [width, height] of [
      [1080, 1440],
      [720, 1600],
      [1080, 1921],
    ])
      assert.equal(checkVideo(video({ width, height }), SETTINGS), "videoCv.errors.landscape");
    for (const [width, height] of [
      [720, 1280],
      [1080, 1920],
      [1920, 1080],
    ])
      assert.equal(checkVideo(video({ width, height }), SETTINGS), undefined);
    // Durée inconnue ou dimensions sans rotation : l'API tranche sur le contenu réel.
    assert.equal(
      checkVideo(video({ durationMs: null, width: 1920, height: 1080 }), SETTINGS),
      undefined,
    );
  });

  it("statuts : actions permises (publication d'un brouillon complet uniquement)", () => {
    assert.deepEqual(videoCvActions({ ...VIDEO_CV, status: "PROCESSING" }), {
      canEditMetadata: true,
      canPublish: false,
      canReplace: false,
      canArchive: false,
      canDelete: true,
      canPlay: false,
    });
    assert.equal(videoCvActions(VIDEO_CV).canPublish, false);
    assert.equal(videoCvActions({ ...VIDEO_CV, missingForPublication: [] }).canPublish, true);
    assert.equal(
      videoCvActions({ ...VIDEO_CV, status: "PUBLISHED", missingForPublication: [] }).canPublish,
      false,
    );
    assert.equal(videoCvActions({ ...VIDEO_CV, status: "REFUSED" }).canReplace, true);
    assert.equal(videoCvActions({ ...VIDEO_CV, status: "ARCHIVED" }).canEditMetadata, false);
    assert.equal(videoCvActions({ ...VIDEO_CV, status: "ARCHIVED" }).canArchive, false);
  });

  it("CV en cours, suivi du traitement, durée lisible", () => {
    assert.equal(currentVideoCv([{ ...VIDEO_CV, status: "ARCHIVED" }]), null);
    assert.equal(currentVideoCv([{ ...VIDEO_CV, id: "a", status: "ARCHIVED" }, VIDEO_CV])?.id, ID);
    assert.equal(shouldPoll({ ...VIDEO_CV, status: "PROCESSING" }, 1000), true);
    assert.equal(shouldPoll({ ...VIDEO_CV, status: "PROCESSING" }, 11 * 60_000), false);
    assert.equal(shouldPoll(VIDEO_CV, 0), false);
    assert.equal(shouldPoll(null, 0), false);
    assert.equal(formatDuration(45_000), "0:45");
    assert.equal(formatDuration(90_400), "1:30");
  });

  it("sélecteur : annulation, vidéo choisie (durée en ms), valeurs de repli ; autorisation refusée", async () => {
    assert.deepEqual(pickVideoOutcome({ canceled: true, assets: null }), { status: "canceled" });
    assert.deepEqual(
      pickVideoOutcome({
        canceled: false,
        assets: [
          {
            uri: "file:///v",
            fileName: null,
            mimeType: "video/quicktime",
            fileSize: 10,
            duration: 31_000,
            width: 1080,
            height: 1920,
          },
        ],
      }),
      {
        status: "picked",
        video: {
          uri: "file:///v",
          name: "video.mov",
          mimeType: "video/quicktime",
          size: 10,
          durationMs: 31_000,
          width: 1080,
          height: 1920,
        },
      },
    );
    let launched = false;
    const denied = await withCameraPermission(
      () => Promise.resolve({ granted: false }),
      () => {
        launched = true;
        return Promise.resolve({ status: "canceled" } as const);
      },
    );
    assert.deepEqual(denied, { status: "denied" });
    assert.equal(launched, false);
  });

  it("erreurs de l'API → messages distincts", () => {
    const http = (
      status: number,
      code: string,
      issue?: { path: string; code: string },
    ): ApiError => ({
      kind: "http",
      status,
      problem: {
        type: "x",
        title: "x",
        status,
        code,
        ...(issue === undefined ? {} : { errors: [issue] }),
      },
    });
    const cases: [ApiError, VideoCvErrorKey][] = [
      [http(409, "CONFLICT", { path: "", code: "video_exists" }), "videoCv.errors.alreadyExists"],
      [
        http(409, "CONFLICT", { path: "status", code: "invalid_status" }),
        "videoCv.errors.invalidStatus",
      ],
      [http(409, "CONFLICT", { path: "title", code: "required" }), "videoCv.errors.incomplete"],
      [
        http(409, "CONFLICT", { path: "profile", code: "required" }),
        "videoCv.errors.profileRequired",
      ],
      [http(413, "PAYLOAD_TOO_LARGE"), "videoCv.errors.tooLarge"],
      [
        http(415, "UNSUPPORTED_MEDIA_TYPE", { path: "video", code: "unsupported_format" }),
        "videoCv.errors.unsupportedFormat",
      ],
      [
        http(422, "UNPROCESSABLE_CONTENT", { path: "video", code: "duration" }),
        "videoCv.errors.duration",
      ],
      [
        http(422, "UNPROCESSABLE_CONTENT", { path: "video", code: "orientation" }),
        "videoCv.errors.landscape",
      ],
      [
        http(422, "UNPROCESSABLE_CONTENT", { path: "video", code: "type_mismatch" }),
        "videoCv.errors.typeMismatch",
      ],
      [
        http(422, "UNPROCESSABLE_CONTENT", { path: "thumbnail", code: "dimensions" }),
        "videoCv.errors.thumbnailFailed",
      ],
      [
        http(422, "UNPROCESSABLE_CONTENT", { path: "video", code: "invalid_content" }),
        "videoCv.errors.invalidFile",
      ],
      [http(400, "VALIDATION_FAILED", { path: "video", code: "empty" }), "videoCv.errors.empty"],
      [
        http(400, "VALIDATION_FAILED", { path: "skillIds.0", code: "unknown_or_inactive" }),
        "videoCv.errors.referenceUnavailable",
      ],
      [http(404, "NOT_FOUND"), "videoCv.errors.notFound"],
      [http(503, "SERVICE_UNAVAILABLE"), "videoCv.errors.storageUnavailable"],
      [{ kind: "network", message: "x" }, "videoCv.errors.network"],
      [{ kind: "timeout", timeoutMs: 1 }, "videoCv.errors.timeout"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeVideoCvError(error).key, key, JSON.stringify(error));
    }
  });

  it("textes FR : guide en 5 points, statuts du CDC, erreurs", () => {
    const keys = new Set(flattenKeys(fr));
    for (const step of VIDEO_GUIDE_STEPS) {
      assert.ok(keys.has(`videoCv.guide.steps.${step}.title`), step);
      assert.ok(keys.has(`videoCv.guide.steps.${step}.hint`), step);
    }
    assert.deepEqual(
      [...VIDEO_GUIDE_STEPS],
      ["introduction", "experience", "skills", "availability", "motivation"],
    );
    for (const status of VIDEO_CV_STATUSES) {
      assert.ok(keys.has(`videoCv.status.${status}`), status);
      assert.ok(keys.has(`videoCv.statusHint.${status}`), status);
    }
    for (const key of Object.keys(fr.videoCv.errors)) assert.ok(keys.has(`videoCv.errors.${key}`));
    assert.deepEqual(
      [...VIDEO_CV_STATUSES],
      ["DRAFT", "PROCESSING", "PUBLISHED", "REFUSED", "ARCHIVED"],
    );
  });
});
