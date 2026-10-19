import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { ar } from "../../i18n/resources/ar.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import {
  checkAttachment,
  CLOSED_NOTICES,
  dayKey,
  dayKind,
  describeMessagingError,
  describeUploadError,
  formatSize,
  hourLabel,
  mergeMessages,
  messageText,
} from "./messaging.ts";
import { type AppendAttachment, createMessagingApi } from "./messagingApi.ts";
import { isConversation, isMessage } from "./responses.ts";
import { CLOSED_REASONS, type Conversation, type Message } from "./types.ts";

// Réponses de TEST uniquement, au format de apps/api/src/messaging/messaging.schemas.ts (serveur local, pas l'API).
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const CONVERSATION: Conversation = {
  id: ID,
  job: { id: "job", title: "Offre test" },
  counterpart: { side: "COMPANY", name: "Entreprise test", headline: null },
  applicationId: "application",
  applicationStatus: "SENT",
  invitationId: null,
  openedBy: "CANDIDATE",
  lastMessage: {
    kind: "TEXT",
    mine: true,
    excerpt: "Bonjour",
    attachmentFilename: null,
    systemEvent: null,
    createdAt: "2026-10-04T10:00:00.000Z",
  },
  unreadCount: 0,
  archived: false,
  blockedByMe: false,
  canSend: true,
  closedReason: null,
  lastActivityAt: "2026-10-04T10:00:00.000Z",
  createdAt: "2026-10-04T09:00:00.000Z",
};
const message = (id: string, createdAt: string, patch: Partial<Message> = {}): Message => ({
  id,
  kind: "TEXT",
  senderSide: "CANDIDATE",
  mine: true,
  body: "Bonjour",
  system: null,
  attachment: null,
  createdAt,
  ...patch,
});
const FILE: PickedFile = {
  uri: "file:///cv.pdf",
  name: "cv.pdf",
  mimeType: "application/pdf",
  size: 1000,
};
const appendBlob: AppendAttachment = (form, file) => {
  form.append("file", new Blob(["x"], { type: file.mimeType }), file.name);
};

const received: { method: string; url: string; authorization?: string; body: string }[] = [];
const replies = new Map<string, { status: number; body?: unknown }>();
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString("latin1")));
    request.on("end", () => {
      const url = request.url ?? "";
      received.push({
        method: request.method ?? "",
        url,
        authorization: request.headers.authorization,
        body: raw,
      });
      const reply = replies.get(`${request.method ?? ""} ${url.split("?")[0] ?? ""}`);
      if (reply === undefined) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(reply.status, { "content-type": "application/json" });
      response.end(reply.body === undefined ? "" : JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

beforeEach(() => {
  received.splice(0);
  replies.clear();
});

const api = (space: "candidate" | "recruiter" = "candidate") =>
  createMessagingApi(createApiClient({ baseUrl }), space, appendBlob);

describe("messagerie : client API (serveur local de test)", () => {
  it("routes de l'espace, jeton en Bearer ; aucun identifiant de compte envoyé", async () => {
    replies.set(`POST /v1/recruiter/conversations`, {
      status: 200,
      body: { conversation: CONVERSATION, created: true },
    });
    replies.set(`POST /v1/recruiter/conversations/${ID}/messages`, {
      status: 201,
      body: { message: message("m1", "2026-10-04T10:00:00.000Z") },
    });
    replies.set(`GET /v1/recruiter/conversations`, {
      status: 200,
      body: { items: [CONVERSATION], nextCursor: null },
    });
    const recruiter = api("recruiter");
    const opened = await recruiter.open("jeton", { invitationId: "invitation" });
    assert.equal(opened.ok && opened.data.created, true);
    await recruiter.send("jeton", ID, "Bonjour");
    await recruiter.list("jeton", { archived: true, cursor: "c2" });
    assert.deepEqual(
      received.map((call) => [call.method, call.url, call.authorization]),
      [
        ["POST", "/v1/recruiter/conversations", "Bearer jeton"],
        ["POST", `/v1/recruiter/conversations/${ID}/messages`, "Bearer jeton"],
        ["GET", "/v1/recruiter/conversations?archived=true&cursor=c2&limit=20", "Bearer jeton"],
      ],
    );
    assert.deepEqual(JSON.parse(received[0]?.body ?? "{}"), { invitationId: "invitation" });
    assert.deepEqual(JSON.parse(received[1]?.body ?? "{}"), { body: "Bonjour" });
    for (const call of received) {
      for (const key of ["candidateId", "userId", "ownerId", "companyId", "recipientId"]) {
        assert.equal(call.url.includes(key) || call.body.includes(key), false, key);
      }
    }
  });

  it("pièce jointe : multipart (champ file seul), POST ; lecture : adresse authentifiée de la conversation", async () => {
    replies.set(`POST /v1/candidate/conversations/${ID}/attachments`, {
      status: 201,
      body: {
        message: message("m2", "2026-10-04T10:01:00.000Z", {
          kind: "ATTACHMENT",
          body: null,
          attachment: { filename: "cv.pdf", mimeType: "application/pdf", sizeBytes: 1000 },
        }),
      },
    });
    const sent = await api().sendAttachment("jeton", ID, FILE);
    assert.equal(sent.ok && sent.data.message.attachment?.filename, "cv.pdf");
    assert.match(received[0]?.body ?? "", /name="file"; filename="cv.pdf"/);
    assert.equal(
      api().attachmentUrl(ID, "m2"),
      `${baseUrl}/v1/candidate/conversations/${ID}/messages/m2/attachment`,
    );
  });

  it("envoi non confirmé (réponse inattendue) : erreur, jamais un message affiché comme envoyé", async () => {
    replies.set(`POST /v1/candidate/conversations/${ID}/messages`, {
      status: 201,
      body: { ok: true },
    });
    const sent = await api().send("jeton", ID, "Bonjour");
    assert.deepEqual(!sent.ok && sent.error, { kind: "parse", status: 201 });
    replies.set(`GET /v1/candidate/conversations/${ID}/messages`, {
      status: 200,
      body: { items: [{ ...message("m3", "x"), kind: "VOICE" }], nextCursor: null },
    });
    assert.equal((await api().messages("jeton", ID)).ok, false);
  });

  it("signalement : route de l'espace, réponse contrôlée", async () => {
    replies.set("POST /v1/candidate/reports", {
      status: 201,
      body: {
        report: {
          id: "r1",
          targetType: "MESSAGE",
          targetId: "m1",
          category: "SPAM",
          status: "OPEN",
          createdAt: "2026-10-04T10:00:00.000Z",
        },
      },
    });
    const report = await api().report("jeton", {
      targetType: "MESSAGE",
      targetId: "m1",
      category: "SPAM",
      description: null,
    });
    assert.equal(report.ok && report.data.report.status, "OPEN");
    replies.set("POST /v1/candidate/reports", {
      status: 201,
      body: { report: { id: "r1", status: "DONE" } },
    });
    assert.equal(
      (
        await api().report("jeton", {
          targetType: "MESSAGE",
          targetId: "m1",
          category: "SPAM",
          description: null,
        })
      ).ok,
      false,
    );
  });
});

describe("messagerie : formes du contrat", () => {
  it("conversation fermée, nom du candidat masqué après retrait, invitation à l'origine", () => {
    assert.equal(isConversation(CONVERSATION), true);
    assert.equal(
      isConversation({
        ...CONVERSATION,
        counterpart: { side: "CANDIDATE", name: null, headline: null },
        canSend: false,
        closedReason: "WITHDRAWN",
        applicationStatus: "WITHDRAWN",
      }),
      true,
    );
    assert.equal(isConversation({ ...CONVERSATION, closedReason: "MUTED" }), false);
    assert.equal(isConversation({ ...CONVERSATION, unreadCount: "1" }), false);
  });

  it("messages : texte, pièce jointe, système ; formes inconnues refusées", () => {
    assert.equal(isMessage(message("m1", "t")), true);
    assert.equal(
      isMessage(
        message("m2", "t", {
          kind: "SYSTEM",
          senderSide: null,
          mine: false,
          body: null,
          system: {
            event: "APPLICATION_STATUS",
            status: "SHORTLISTED",
            invitationKind: null,
            invitationStatus: null,
          },
        }),
      ),
      true,
    );
    assert.equal(
      isMessage(
        message("m3", "t", {
          attachment: { filename: "a.gif", mimeType: "image/gif" as never, sizeBytes: 1 },
        }),
      ),
      false,
    );
  });
});

describe("messagerie : erreurs et règles d'affichage", () => {
  const http = (
    status: number,
    errors: { path: string; code: string }[] = [],
    extra = {},
  ): ApiError => ({
    kind: "http",
    status,
    problem: { type: "x", title: "x", status, code: "X", errors, ...extra },
  });

  it("codes de l'API → messages (401, 403, 404, 409, 413, 415, 422, 429, 5xx)", () => {
    const cases: [ApiError, string][] = [
      [http(404), "messaging.errors.notFound"],
      [http(403), "messaging.errors.forbidden"],
      [http(403, [{ path: "company", code: "restricted" }]), "messaging.errors.companyRestricted"],
      [http(409, [{ path: "company", code: "required" }]), "messaging.errors.companyRequired"],
      [http(409, [{ path: "conversation", code: "blocked" }]), "messaging.errors.blocked"],
      [http(409, [{ path: "conversation", code: "unavailable" }]), "messaging.errors.unavailable"],
      [
        http(409, [{ path: "applicationId", code: "application_withdrawn" }]),
        "messaging.errors.withdrawn",
      ],
      [
        http(409, [{ path: "invitationId", code: "invitation_closed" }]),
        "messaging.errors.invitationClosed",
      ],
      [
        http(409, [{ path: "conversation", code: "awaiting_reply" }]),
        "messaging.errors.awaitingReply",
      ],
      [
        http(409, [{ path: "targetId", code: "already_reported" }]),
        "messaging.errors.alreadyReported",
      ],
      [http(400, [{ path: "targetId", code: "not_reportable" }]), "messaging.errors.notReportable"],
      [http(400, [{ path: "file", code: "required" }]), "messaging.errors.emptyFile"],
      [http(400, [{ path: "body", code: "too_big" }]), "messaging.errors.invalidForm"],
      [http(413), "messaging.errors.tooLarge"],
      [http(415), "messaging.errors.unsupportedFile"],
      [http(422), "messaging.errors.invalidFile"],
      [
        http(503, [{ path: "", code: "storage_unavailable" }]),
        "messaging.errors.storageUnavailable",
      ],
      [http(502), "messaging.errors.serviceUnavailable"],
      [{ kind: "network", message: "x" }, "messaging.errors.network"],
      [{ kind: "parse", status: 200 }, "messaging.errors.unexpected"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeMessagingError(error).key, key, JSON.stringify(error));
    }
    assert.deepEqual(describeMessagingError(http(401)), {
      key: "messaging.errors.sessionExpired",
      params: {},
      sessionExpired: true,
    });
  });

  it("limites anti-spam (429) : message propre à chaque limite, délai transmis", () => {
    const limited = (code: string) =>
      describeMessagingError(http(429, [{ path: "", code }], { retryAfterSeconds: 42 }));
    assert.deepEqual(limited("message_rate_limit"), {
      key: "messaging.errors.tooManyMessages",
      params: { seconds: 42 },
      sessionExpired: false,
    });
    assert.equal(limited("conversation_daily_limit").key, "messaging.errors.tooManyConversations");
    assert.equal(limited("report_daily_limit").key, "messaging.errors.tooManyReports");
  });

  it("envoi d'une pièce jointe interrompu (réseau, délai) ; contrôle local du fichier", () => {
    assert.equal(
      describeUploadError({ kind: "network", message: "x" }).key,
      "messaging.errors.uploadInterrupted",
    );
    assert.equal(
      describeUploadError({ kind: "timeout", timeoutMs: 1 }).key,
      "messaging.errors.uploadInterrupted",
    );
    assert.equal(checkAttachment(FILE), undefined);
    assert.equal(checkAttachment({ ...FILE, mimeType: "image/jpg", name: "a.jpg" }), undefined);
    assert.equal(checkAttachment({ ...FILE, size: 6 * 1024 * 1024 }), "messaging.errors.tooLarge");
    assert.equal(checkAttachment({ ...FILE, size: 0 }), "messaging.errors.emptyFile");
    assert.equal(
      checkAttachment({ ...FILE, mimeType: "video/mp4", name: "a.mp4" }),
      "messaging.errors.unsupportedFile",
    );
  });

  it("texte : espaces de bord retirés, vide ou trop long refusé ; fusion des pages sans doublon, plus récent d'abord", () => {
    assert.equal(messageText("  Bonjour  "), "Bonjour");
    assert.equal(messageText("   "), null);
    assert.equal(messageText("a".repeat(2001)), null);
    const merged = mergeMessages(
      [message("a", "2026-10-04T10:00:00.000Z"), message("b", "2026-10-04T10:01:00.000Z")],
      [
        message("b", "2026-10-04T10:01:00.000Z", { body: "à jour" }),
        message("c", "2026-10-04T10:02:00.000Z"),
      ],
    );
    assert.deepEqual(
      merged.map((m) => [m.id, m.body]),
      [
        ["c", "Bonjour"],
        ["b", "à jour"],
        ["a", "Bonjour"],
      ],
    );
    assert.deepEqual(formatSize(512 * 1024), { value: "512", unit: "KB" });
    assert.deepEqual(formatSize(1.25 * 1024 * 1024), { value: "1,3", unit: "MB" });
  });

  it("textes FR : erreurs, conversations fermées ; catalogue AR complet", () => {
    const keys = new Set(flattenKeys(fr));
    for (const reason of CLOSED_REASONS) assert.ok(keys.has(CLOSED_NOTICES[reason]), reason);
    for (const key of Object.keys(fr.messaging.errors))
      assert.ok(keys.has(`messaging.errors.${key}`));
    assert.deepEqual(flattenKeys(ar.messaging), flattenKeys(fr.messaging));
  });
});

describe("messagerie : séparateurs de jour et heure des messages", () => {
  it("aujourd'hui, hier, puis la date ; heure locale sur chaque bulle", () => {
    const now = new Date(2026, 9, 18, 15, 0);
    const at = (day: number, hour: number) => new Date(2026, 9, day, hour, 5).toISOString();
    assert.equal(dayKind(at(18, 9), now), "today");
    assert.equal(dayKind(at(17, 23), now), "yesterday");
    assert.equal(dayKind(at(3, 8), now), "03/10/2026");
    assert.equal(dayKey(at(18, 9)), dayKey(at(18, 22)));
    assert.notEqual(dayKey(at(18, 9)), dayKey(at(17, 9)));
    assert.equal(hourLabel(at(18, 9)), "09:05");
    assert.equal(hourLabel("pas une date"), "");
  });
});
