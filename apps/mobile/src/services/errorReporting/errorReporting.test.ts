import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { REDACTED, redact, redactText } from "./redaction.ts";
import {
  apiSink,
  combineSinks,
  type ApiFailure,
  createErrorReporter,
  type ErrorReport,
  installGlobalErrorHandler,
  isReportableFailure,
} from "./reporter.ts";

// Valeurs de TEST uniquement : aucun secret réel.
const SESSION_TOKEN = `testsessiontoken_${"a".repeat(30)}`;
const UUID = "0b6f0f5e-1111-4222-8333-944455556666";

const capture = () => {
  const reports: ErrorReport[] = [];
  const reporter = createErrorReporter(
    (report) => reports.push(report),
    () => new Date("2026-10-05T00:00:00.000Z"),
  );
  return { reports, reporter };
};

describe("masquage avant signalement (mêmes règles que l'API)", () => {
  it("clés sensibles masquées, champs techniques conservés", () => {
    assert.deepEqual(
      redact({
        source: "app",
        screen: "Login",
        identifier: "alice@example.com",
        password: "secret-test",
        verificationCode: "123456",
        token: SESSION_TOKEN,
        file: { uri: "file:///data/video.mp4", size: 10 },
      }),
      {
        source: "app",
        screen: "Login",
        identifier: REDACTED,
        password: REDACTED,
        verificationCode: REDACTED,
        token: REDACTED,
        file: { uri: REDACTED, size: 10 },
      },
    );
  });

  it("texte libre : jeton, lien privé signé, adresse, téléphone, code", () => {
    const text = redactText(
      `Bearer ${SESSION_TOKEN} https://api.example.test/v1/candidate/video-cvs/${UUID}/video?v=1&sig=x ` +
        "alice@example.com 0612345678 code=482913",
    );
    assert.equal(text.includes(SESSION_TOKEN), false);
    assert.equal(text.includes("sig=x"), false);
    assert.equal(text.includes("alice@example.com"), false);
    assert.equal(text.includes("0612345678"), false);
    assert.equal(text.includes("482913"), false);
    assert.equal(text.includes(`/v1/candidate/video-cvs/${UUID}/video`), false);
    assert.equal(
      redactText("https://private.test/a.mp4 file:///data/video.mp4 s3://bucket/key"),
      `${REDACTED} ${REDACTED} ${REDACTED}`,
    );
  });
});

describe("signalement des erreurs de l'application", () => {
  it("exception : nom, message et pile masqués, contexte sûr", () => {
    const { reports, reporter } = capture();
    reporter.captureException(new RangeError(`jeton ${SESSION_TOKEN} refusé`), {
      screen: "VideoCv",
      password: "secret-test",
    });
    assert.equal(reports.length, 1);
    const [report] = reports;
    assert.equal(report?.name, "RangeError");
    assert.equal(report?.message.includes(SESSION_TOKEN), false);
    assert.equal(report?.stack?.includes(SESSION_TOKEN), false);
    assert.deepEqual(report?.context, { source: "app", screen: "VideoCv", password: REDACTED });
    assert.equal(report?.occurredAt, "2026-10-05T00:00:00.000Z");
  });

  it("une destination en échec ne fait jamais échouer l'application", () => {
    const reporter = createErrorReporter(() => {
      throw new Error("destination indisponible");
    });
    assert.doesNotThrow(() => reporter.captureException(new Error("x")));
  });

  it("gestionnaire global : signale puis transmet au gestionnaire d'origine (comportement inchangé)", () => {
    const { reports, reporter } = capture();
    const seen: unknown[] = [];
    let handler: ((error: unknown, isFatal?: boolean) => void) | undefined = (error) =>
      seen.push(error);
    const errorUtils = {
      getGlobalHandler: () => handler,
      setGlobalHandler: (next: (error: unknown, isFatal?: boolean) => void) => {
        handler = next;
      },
    };
    assert.equal(installGlobalErrorHandler(reporter, errorUtils), true);
    const error = new Error("rendu impossible");
    handler?.(error, true);
    assert.deepEqual(seen, [error]);
    assert.deepEqual(reports[0]?.context, { source: "app", kind: "global", fatal: true });
    assert.equal(installGlobalErrorHandler(reporter, undefined), false);
  });
});

describe("appels à l'API en échec", () => {
  let server: Server;
  let baseUrl: string;
  let status = 500;

  before(async () => {
    server = createServer((_request, response) => {
      response.writeHead(status, { "content-type": "application/problem+json" });
      response.end(JSON.stringify({ type: "x", title: "x", status, code: "INTERNAL_ERROR" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server.close();
  });

  it("panne et 5xx signalés ; 4xx attendus ignorés", () => {
    assert.equal(isReportableFailure({ kind: "network", message: "x" }), true);
    assert.equal(isReportableFailure({ kind: "timeout", timeoutMs: 1 }), true);
    assert.equal(isReportableFailure({ kind: "parse", status: 200 }), true);
    assert.equal(isReportableFailure({ kind: "http", status: 503 }), true);
    assert.equal(isReportableFailure({ kind: "http", status: 400 }), false);
    assert.equal(isReportableFailure({ kind: "http", status: 401 }), false);
  });

  it("le client transmet l'échec : chemin sans chaîne de requête, jamais le jeton ni le corps", async () => {
    const { reports, reporter } = capture();
    const failures: ApiFailure[] = [];
    const client = createApiClient({
      baseUrl,
      onFailure: (failure) => {
        failures.push(failure);
        reporter.captureApiFailure(failure);
      },
    });
    status = 500;
    const result = await client.post(
      "/v1/auth/password/reset?identifier=alice@example.com",
      { identifier: "alice@example.com", code: "482913", password: "secret-test" },
      { token: SESSION_TOKEN },
    );
    assert.equal(result.ok, false);
    assert.equal(failures.length, 1);
    assert.equal(reports.length, 1);
    const [report] = reports;
    assert.equal(report?.name, "ApiFailure");
    assert.equal(report?.context["path"], "/v1/auth/password/reset");
    assert.equal(report?.context["status"], 500);
    assert.equal(report?.context["errorCode"], "INTERNAL_ERROR");
    const serialized = JSON.stringify(report);
    for (const secret of [SESSION_TOKEN, "alice@example.com", "482913", "secret-test"]) {
      assert.equal(serialized.includes(secret), false, secret);
    }

    status = 404;
    await client.get("/v1/inconnu");
    assert.equal(failures.length, 2, "le client transmet tout échec");
    assert.equal(reports.length, 1, "un 4xx attendu n'est pas signalé");
  });

  it("un signalement en échec ne change pas le résultat de l'appel", async () => {
    const client = createApiClient({
      baseUrl,
      onFailure: () => {
        throw new Error("signalement impossible");
      },
    });
    status = 500;
    const result = await client.get("/v1/x");
    assert.equal(!result.ok && result.error.kind, "http");
  });
});

it("redacts quoted JSON credentials and error names", () => {
  assert.equal(
    redactText('failed {"password":"short-secret","token":"short-token"}').includes("short-secret"),
    false,
  );
  assert.equal(
    redactText('failed {"password":"short-secret","token":"short-token"}').includes("short-token"),
    false,
  );
  const { reporter, reports } = capture();
  assert.equal(
    redactText(
      "postgresql://test-user:test-password@localhost/test redis://test-user:test-password@localhost",
    ),
    `${REDACTED} ${REDACTED}`,
  );
  assert.deepEqual(redact({ videoUrl: "/private/media", pwd: "short-secret" }), {
    videoUrl: REDACTED,
    pwd: REDACTED,
  });
  const error = new Error("test");
  error.name = "Bearer short-token";
  reporter.captureException(error);
  assert.equal(reports[0]?.name, `Bearer ${REDACTED}`);
});

describe("destination API des signalements (§14 « Technique »)", () => {
  it("envoie un signalement réduit : valeurs simples, pile tronquée, en-têtes de l'application", async () => {
    const sent: { url: string; init: RequestInit | undefined }[] = [];
    const sink = apiSink(
      "http://127.0.0.1:1/v1/telemetry/errors",
      { "x-choofcv-platform": "ios" },
      (url, init) => {
        sent.push({ url: String(url), init });
        return Promise.resolve(new Response(null, { status: 202 }));
      },
    );
    sink({
      name: "TypeError",
      message: "x".repeat(3000),
      stack: "s".repeat(900),
      context: { screen: "VideoCv", nested: { a: 1 }, count: 2 },
      occurredAt: "2026-10-09T00:00:00.000Z",
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sent.length, 1);
    assert.equal(new Headers(sent[0]?.init?.headers).get("x-choofcv-platform"), "ios");
    const body = JSON.parse(String(sent[0]?.init?.body)) as {
      name: string;
      message: string;
      context: Record<string, unknown>;
    };
    assert.equal(body.name, "TypeError");
    assert.equal(body.message.length, 2000);
    assert.deepEqual(Object.keys(body.context).sort(), ["count", "screen", "stack"]);
    assert.equal(String(body.context["stack"]).length, 500);
  });

  it("sans adresse d'API : rien n'est envoyé ; un envoi en échec ne casse rien", async () => {
    let calls = 0;
    const failing: typeof fetch = () => {
      calls += 1;
      return Promise.reject(new Error("réseau"));
    };
    const report = { name: "E", message: "m", stack: undefined, context: {}, occurredAt: "x" };
    apiSink(null, {}, failing)(report);
    assert.equal(calls, 0);
    assert.doesNotThrow(() =>
      combineSinks(
        () => {
          throw new Error("console");
        },
        apiSink("http://x/t", {}, failing),
      )(report),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls, 1);
  });

  it("le client API ajoute les en-têtes de l'application à chaque appel", async () => {
    let seen: Headers | undefined;
    const client = createApiClient({
      baseUrl: "http://127.0.0.1:1",
      headers: { "x-choofcv-app-version": "1.0.0" },
      fetch: (_url, init) => {
        seen = new Headers(init?.headers);
        return Promise.resolve(new Response("{}", { status: 200 }));
      },
    });
    await client.get("/v1/x");
    assert.equal(seen?.get("x-choofcv-app-version"), "1.0.0");
    assert.equal(seen?.get("Accept"), "application/json");
  });
});
