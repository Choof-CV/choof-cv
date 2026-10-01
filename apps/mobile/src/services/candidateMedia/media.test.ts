import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import {
  checkCv,
  checkPhoto,
  describeMediaError,
  formatFileSize,
  type MediaErrorKey,
  pickOutcome,
  withCameraPermission,
} from "./media.ts";
import { type AppendFile, createMediaApi, UPLOAD_TIMEOUT_MS } from "./mediaApi.ts";
import type { CandidateCv, PickedFile, ProfilePhoto } from "./types.ts";

// Fichiers et réponses de TEST uniquement.
const PHOTO: ProfilePhoto = {
  mimeType: "image/png",
  sizeBytes: 2048,
  width: 320,
  height: 320,
  createdAt: "2026-09-29T08:00:00.000Z",
  updatedAt: "2026-09-29T08:00:00.000Z",
};
const CV: CandidateCv = {
  filename: "CV test.pdf",
  mimeType: "application/pdf",
  sizeBytes: 1_300_000,
  createdAt: "2026-09-29T08:00:00.000Z",
  updatedAt: "2026-09-29T09:30:00.000Z",
};
const OWNER_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];
const file = (name: string, mimeType: string, size: number | null = 1000): PickedFile => ({
  uri: `file:///cache/${name}`,
  name,
  mimeType,
  size,
});

/** Tests Node : le fichier est un Blob (React Native envoie `{ uri, name, type }`). */
const appendBlob: AppendFile = (form, picked) => {
  form.append(
    "file",
    new Blob([`contenu de ${picked.name}`], { type: picked.mimeType }),
    picked.name,
  );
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
let photo: ProfilePhoto | null = null;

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
      const json = (status: number, body: unknown, type = "application/json") => {
        response.writeHead(status, { "content-type": type });
        response.end(JSON.stringify(body));
      };
      if (request.headers.authorization === "Bearer expire") {
        json(
          401,
          { type: "x", title: "x", status: 401, code: "UNAUTHORIZED" },
          "application/problem+json",
        );
        return;
      }
      if (raw.includes('filename="gif.gif"')) {
        json(
          415,
          {
            type: "x",
            title: "x",
            status: 415,
            code: "UNSUPPORTED_MEDIA_TYPE",
            errors: [{ path: "file", code: "unsupported_format" }],
          },
          "application/problem+json",
        );
        return;
      }
      const url = request.url ?? "";
      if (url.endsWith("/photo") && request.method === "GET") return json(200, { photo });
      if (url.endsWith("/photo") && request.method === "PUT") {
        photo = {
          ...PHOTO,
          updatedAt: new Date(Date.parse(PHOTO.updatedAt) + received.length).toISOString(),
        };
        return json(200, { photo });
      }
      if (url.endsWith("/photo") && request.method === "DELETE") {
        photo = null;
        response.writeHead(204);
        response.end();
        return;
      }
      if (url.endsWith("/cv") && request.method === "GET") return json(200, { cv: null });
      if (url.endsWith("/cv") && request.method === "PUT") return json(200, { cv: CV });
      response.writeHead(204);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("photo de profil : client API (/v1/candidate/profile/photo)", () => {
  it("état vide, ajout, affichage, remplacement, suppression", async () => {
    const api = createMediaApi(createApiClient({ baseUrl }), appendBlob);
    const empty = await api.getPhoto("jeton");
    assert.deepEqual(empty.ok && empty.data, { photo: null });

    const added = await api.uploadPhoto("jeton", file("photo.png", "image/png"));
    assert.ok(added.ok);
    const first = added.data.photo;
    assert.equal(first.width, 320);
    // Affichage : adresse authentifiée du contenu, versionnée par la date de mise à jour.
    const firstUrl = api.photoUrl(first);
    assert.equal(
      firstUrl,
      `${baseUrl}/v1/candidate/profile/photo/content?v=${encodeURIComponent(first.updatedAt)}`,
    );

    const replaced = await api.uploadPhoto("jeton", file("autre.jpg", "image/jpeg"));
    assert.ok(replaced.ok);
    assert.notEqual(api.photoUrl(replaced.data.photo), firstUrl);

    const removed = await api.removePhoto("jeton");
    assert.equal(removed.ok && removed.status, 204);
    const after = await api.getPhoto("jeton");
    assert.deepEqual(after.ok && after.data, { photo: null });

    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "GET /v1/candidate/profile/photo",
        "PUT /v1/candidate/profile/photo",
        "PUT /v1/candidate/profile/photo",
        "DELETE /v1/candidate/profile/photo",
        "GET /v1/candidate/profile/photo",
      ],
    );
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
  });

  it("envoi multipart : le seul champ est le fichier, aucun identifiant de propriétaire", async () => {
    const api = createMediaApi(createApiClient({ baseUrl }), appendBlob);
    await api.uploadPhoto("jeton", file("photo.png", "image/png"));
    await api.uploadCv("jeton", file("cv.pdf", "application/pdf"));
    for (const call of received.splice(0)) {
      assert.match(call.contentType ?? "", /^multipart\/form-data; boundary=/);
      const fields = [...call.body.matchAll(/form-data; name="([^"]+)"/g)].map((match) => match[1]);
      assert.deepEqual(fields, ["file"]);
      for (const key of OWNER_KEYS) assert.equal(call.body.includes(key), false, key);
    }
    assert.equal(UPLOAD_TIMEOUT_MS >= 60_000, true);
  });

  it("erreur de format (415) et session expirée (401) : messages et retour à la connexion", async () => {
    const api = createMediaApi(createApiClient({ baseUrl }), appendBlob);
    const refused = await api.uploadPhoto("jeton", file("gif.gif", "image/png"));
    assert.equal(
      !refused.ok && describeMediaError(refused.error).key,
      "media.errors.unsupportedFormat",
    );
    const expired = await api.uploadPhoto("expire", file("photo.png", "image/png"));
    assert.deepEqual(!expired.ok && describeMediaError(expired.error), {
      key: "media.errors.sessionExpired",
      sessionExpired: true,
    });
    received.splice(0);
  });

  it("appareil photo : autorisation refusée → refus signalé, appareil photo jamais ouvert", async () => {
    let launched = false;
    const launch = () => {
      launched = true;
      return Promise.resolve({ status: "canceled" } as const);
    };
    assert.deepEqual(
      await withCameraPermission(() => Promise.resolve({ granted: false }), launch),
      {
        status: "denied",
      },
    );
    assert.equal(launched, false);
    assert.deepEqual(await withCameraPermission(() => Promise.resolve({ granted: true }), launch), {
      status: "canceled",
    });
    assert.equal(launched, true);
  });

  it("contrôles avant envoi : taille, format, fichier vide", () => {
    assert.equal(checkPhoto(file("a.png", "image/png")), undefined);
    assert.equal(checkPhoto(file("a.jpg", "image/jpg", null)), undefined);
    assert.equal(checkPhoto(file("a.gif", "image/gif")), "media.errors.unsupportedFormat");
    assert.equal(checkPhoto(file("a.png", "image/png", 6 * 1024 * 1024)), "media.errors.tooLarge");
    assert.equal(checkPhoto(file("a.png", "image/png", 0)), "media.errors.empty");
  });
});

describe("CV PDF : client API (/v1/candidate/profile/cv)", () => {
  it("état vide, ajout (nom, taille, date), adresse de téléchargement, remplacement, suppression", async () => {
    const api = createMediaApi(createApiClient({ baseUrl }), appendBlob);
    const empty = await api.getCv("jeton");
    assert.deepEqual(empty.ok && empty.data, { cv: null });
    const added = await api.uploadCv("jeton", file("CV test.pdf", "application/pdf"));
    assert.deepEqual(added.ok && added.data.cv, CV);
    assert.equal(
      api.cvUrl(CV),
      `${baseUrl}/v1/candidate/profile/cv/content?v=${encodeURIComponent(CV.updatedAt)}`,
    );
    const replaced = await api.uploadCv("jeton", file("nouveau.pdf", "application/pdf"));
    assert.equal(replaced.ok, true);
    const removed = await api.removeCv("jeton");
    assert.equal(removed.ok, true);
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "GET /v1/candidate/profile/cv",
        "PUT /v1/candidate/profile/cv",
        "PUT /v1/candidate/profile/cv",
        "DELETE /v1/candidate/profile/cv",
      ],
    );
    assert.match(calls[1]?.body ?? "", /filename="CV test\.pdf"/);
  });

  it("session expirée : message et retour à la connexion", async () => {
    const api = createMediaApi(createApiClient({ baseUrl }), appendBlob);
    const expired = await api.getCv("expire");
    assert.equal(!expired.ok && describeMediaError(expired.error).sessionExpired, true);
    received.splice(0);
  });

  it("contrôles avant envoi : PDF uniquement, 10 Mo au plus", () => {
    assert.equal(checkCv(file("cv.pdf", "application/pdf")), undefined);
    assert.equal(checkCv(file("cv.pdf", "application/octet-stream")), undefined);
    assert.equal(checkCv(file("cv.docx", "application/msword")), "media.errors.unsupportedFormat");
    assert.equal(
      checkCv(file("cv.pdf", "application/pdf", 11 * 1024 * 1024)),
      "media.errors.tooLarge",
    );
    assert.equal(checkCv(file("cv.pdf", "application/pdf", 0)), "media.errors.empty");
  });

  it("taille lisible", () => {
    assert.deepEqual(formatFileSize(500), { key: "media.size.kb", value: "1" });
    assert.deepEqual(formatFileSize(245 * 1024), { key: "media.size.kb", value: "245" });
    assert.deepEqual(formatFileSize(1_300_000), { key: "media.size.mb", value: "1,2" });
  });
});

describe("sélecteurs et erreurs de l'API", () => {
  it("résultat du sélecteur : annulation, fichier choisi, valeurs de repli", () => {
    assert.deepEqual(pickOutcome({ canceled: true, assets: null }, { name: "x", mimeType: "y" }), {
      status: "canceled",
    });
    assert.deepEqual(
      pickOutcome(
        {
          canceled: false,
          assets: [{ uri: "file:///a.jpg", fileName: null, mimeType: null, fileSize: 12 }],
        },
        { name: "photo.jpg", mimeType: "image/jpeg" },
      ),
      {
        status: "picked",
        file: { uri: "file:///a.jpg", name: "photo.jpg", mimeType: "image/jpeg", size: 12 },
      },
    );
    assert.deepEqual(
      pickOutcome(
        {
          canceled: false,
          assets: [
            { uri: "file:///cv.pdf", name: "Mon CV.pdf", mimeType: "application/pdf", size: 99 },
          ],
        },
        { name: "cv.pdf", mimeType: "application/pdf" },
      ),
      {
        status: "picked",
        file: { uri: "file:///cv.pdf", name: "Mon CV.pdf", mimeType: "application/pdf", size: 99 },
      },
    );
  });

  it("codes de l'API → messages distincts", () => {
    const http = (status: number, code = "X", issue?: string): ApiError => ({
      kind: "http",
      status,
      problem: {
        type: "x",
        title: "x",
        status,
        code,
        ...(issue === undefined ? {} : { errors: [{ path: "file", code: issue }] }),
      },
    });
    const cases: [ApiError, MediaErrorKey][] = [
      [http(413, "PAYLOAD_TOO_LARGE"), "media.errors.tooLarge"],
      [http(415, "UNSUPPORTED_MEDIA_TYPE", "unsupported_format"), "media.errors.unsupportedFormat"],
      [http(422, "UNPROCESSABLE_CONTENT", "type_mismatch"), "media.errors.typeMismatch"],
      [http(422, "UNPROCESSABLE_CONTENT", "dimensions"), "media.errors.dimensions"],
      [http(422, "UNPROCESSABLE_CONTENT", "invalid_content"), "media.errors.invalidFile"],
      [http(400, "VALIDATION_FAILED", "empty"), "media.errors.empty"],
      [http(400, "BAD_REQUEST"), "media.errors.invalidFile"],
      [
        {
          kind: "http",
          status: 409,
          problem: {
            type: "x",
            title: "x",
            status: 409,
            code: "CONFLICT",
            errors: [{ path: "profile", code: "required" }],
          },
        },
        "media.errors.profileRequired",
      ],
      [http(404, "NOT_FOUND"), "media.errors.notFound"],
      [http(503, "SERVICE_UNAVAILABLE"), "media.errors.storageUnavailable"],
      [{ kind: "network", message: "x" }, "media.errors.network"],
      [{ kind: "timeout", timeoutMs: 1 }, "media.errors.timeout"],
      [{ kind: "config", reason: "x" }, "media.errors.config"],
      [http(500, "INTERNAL_ERROR"), "media.errors.unexpected"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeMediaError(error).key, key, JSON.stringify(error));
    }
  });

  it("toutes les clés utilisées existent dans le catalogue français (arabe : repli O-015)", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "media.errors.permissionDenied",
      "media.errors.tooLarge",
      "media.errors.unsupportedFormat",
      "media.errors.typeMismatch",
      "media.errors.invalidFile",
      "media.errors.dimensions",
      "media.errors.empty",
      "media.errors.profileRequired",
      "media.errors.notFound",
      "media.errors.storageUnavailable",
      "media.errors.openFailed",
      "media.errors.sessionExpired",
      "media.errors.network",
      "media.errors.timeout",
      "media.errors.config",
      "media.errors.unexpected",
      "media.photo.saved",
      "media.photo.removed",
      "media.cv.saved",
      "media.cv.removed",
      "media.cv.add",
      "media.size.kb",
      "media.size.mb",
      "media.confirmDelete.photoTitle",
      "media.confirmDelete.cvTitle",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
