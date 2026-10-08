import { type ArgumentsHost, NotFoundException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildReport,
  type ErrorReport,
  type ErrorReporter,
  reportError,
  setErrorReporter,
} from "../src/common/errors/error-reporter.js";
import { ProblemDetailsFilter } from "../src/common/errors/problem-details.filter.js";
import { isSensitiveKey, REDACTED, redact, redactText } from "../src/common/errors/redaction.js";

// Valeurs de TEST uniquement : aucun secret réel.
const SESSION_TOKEN = `testsessiontoken_${"a".repeat(30)}`;
const UUID = "0b6f0f5e-1111-4222-8333-944455556666";

class CapturingReporter implements ErrorReporter {
  readonly reports: ErrorReport[] = [];
  report(report: ErrorReport): void {
    this.reports.push(report);
  }
}

let previous: ErrorReporter | undefined;
afterEach(() => {
  if (previous !== undefined) setErrorReporter(previous);
  previous = undefined;
});

function capture(): CapturingReporter {
  const reporter = new CapturingReporter();
  previous = setErrorReporter(reporter);
  return reporter;
}

describe("masquage avant signalement", () => {
  it("clés sensibles : mots de passe, jetons, codes, liens, identité", () => {
    for (const key of [
      "password",
      "newPassword",
      "accessToken",
      "session_token",
      "Authorization",
      "cookie",
      "code",
      "verificationCode",
      "x-api-key",
      "storageKey",
      "url",
      "email",
      "phone",
      "firstName",
      "body",
      "headers",
    ]) {
      expect(isSensitiveKey(key), key).toBe(true);
    }
    for (const key of ["source", "method", "path", "status", "errorCode", "requestId"]) {
      expect(isSensitiveKey(key), key).toBe(false);
    }
  });

  it("valeurs imbriquées masquées, structure et champs techniques conservés", () => {
    expect(
      redact({
        source: "http",
        status: 500,
        user: { email: "alice@example.com", password: "secret-test", city: "Rabat" },
        attempts: [{ code: "123456" }],
      }),
    ).toEqual({
      source: "http",
      status: 500,
      user: { email: REDACTED, password: REDACTED, city: "Rabat" },
      attempts: [{ code: REDACTED }],
    });
  });

  it("texte libre : en-tête Bearer, lien présigné, adresse, téléphone, code, jeton", () => {
    const text = redactText(
      [
        `Authorization: Bearer ${SESSION_TOKEN}`,
        "GET https://media.example.test/videos/a.mp4?X-Amz-Signature=abc123&X-Amz-Expires=600",
        "contact alice@example.com ou +212 6 12 34 56 78",
        "code 482913 envoyé",
        `password=hunter2-test token: ${SESSION_TOKEN}`,
        `jeton ${SESSION_TOKEN}`,
      ].join("\n"),
    );
    expect(text).not.toContain(SESSION_TOKEN);
    expect(text).not.toContain("X-Amz-Signature");
    expect(text).not.toContain("media.example.test");
    expect(text).not.toContain("videos/a.mp4");
    expect(redactText("https://private.test/a.mp4 file:///data/video.mp4 s3://bucket/key")).toBe(
      `${REDACTED} ${REDACTED} ${REDACTED}`,
    );
    expect(text).not.toContain("alice@example.com");
    expect(text).not.toContain("+212 6 12 34 56 78");
    expect(text).not.toContain("482913");
    expect(text).not.toContain("hunter2-test");
    expect(text).toContain("[EMAIL]");
    expect(text).toContain("[PHONE]");
    expect(text).toContain("[CODE]");
  });

  it("identifiants techniques lisibles : UUID, horodatage, numéro de ligne d'une pile", () => {
    const text = `video ${UUID} at 2026-10-05T10:00:00.000Z (dist/main.js:123:45)`;
    expect(redactText(text)).toBe(text);
  });

  it("taille et profondeur bornées", () => {
    expect(redactText("x".repeat(5000)).length).toBeLessThanOrEqual(2001);
    const deep = { a: { b: { c: { d: { e: { f: 1 } } } } } };
    expect(JSON.stringify(redact(deep))).toContain(REDACTED);
  });
});

describe("signalement des erreurs inattendues", () => {
  it("message, pile et contexte masqués ; horodatage", () => {
    const error = new Error(`échec pour alice@example.com avec Bearer ${SESSION_TOKEN}`);
    const report = buildReport(
      error,
      { source: "http", path: "/v1/auth/login", password: "secret-test" },
      () => new Date("2026-10-05T00:00:00.000Z"),
    );
    expect(report.name).toBe("Error");
    expect(report.message).not.toContain("alice@example.com");
    expect(report.message).not.toContain(SESSION_TOKEN);
    expect(report.stack).not.toContain(SESSION_TOKEN);
    expect(report.context).toEqual({ source: "http", path: "/v1/auth/login", password: REDACTED });
    expect(report.occurredAt).toBe("2026-10-05T00:00:00.000Z");
  });

  it("un fournisseur en échec ne fait jamais échouer l'appelant", () => {
    previous = setErrorReporter({
      report: () => {
        throw new Error("fournisseur indisponible");
      },
    });
    expect(() => reportError(new Error("x"), { source: "test" })).not.toThrow();
  });

  const host = (url: string) => {
    const response = {
      headersSent: false,
      statusCode: 0,
      body: undefined as unknown,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      type() {
        return this;
      },
      json(value: unknown) {
        this.body = value;
        return this;
      },
    };
    const request = { method: "POST", originalUrl: url, url, id: "req-12345678" };
    return {
      response,
      host: {
        switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
      } as unknown as ArgumentsHost,
    };
  };

  it("erreur 500 d'une requête : signalée avec un contexte sûr (chemin sans chaîne de requête)", () => {
    const reporter = capture();
    const { host: h, response } = host(
      `/v1/auth/password/reset?code=482913&token=${SESSION_TOKEN}`,
    );
    new ProblemDetailsFilter().catch(new TypeError("cannot read x"), h);
    expect(response.statusCode).toBe(500);
    expect(reporter.reports).toHaveLength(1);
    const [report] = reporter.reports;
    expect(report?.name).toBe("TypeError");
    expect(report?.context).toEqual({
      source: "http",
      method: "POST",
      path: "/v1/auth/password/reset",
      status: 500,
      errorCode: "INTERNAL_ERROR",
      requestId: "req-12345678",
    });
    expect(JSON.stringify(report)).not.toContain("482913");
    expect(JSON.stringify(report)).not.toContain(SESSION_TOKEN);
  });

  it("erreurs attendues (4xx) : jamais signalées", () => {
    const reporter = capture();
    const { host: h, response } = host("/v1/inconnu");
    new ProblemDetailsFilter().catch(new NotFoundException(), h);
    expect(response.statusCode).toBe(404);
    expect(reporter.reports).toHaveLength(0);
  });
});

describe("additional privacy regressions", () => {
  it("redacts quoted JSON credentials and user-controlled error names", () => {
    expect(redactText('failed {"password":"short-secret","token":"short-token"}')).not.toContain(
      "short-secret",
    );
    expect(redactText('failed {"password":"short-secret","token":"short-token"}')).not.toContain(
      "short-token",
    );
    expect(
      redactText(
        "postgresql://test-user:test-password@localhost/test redis://test-user:test-password@localhost",
      ),
    ).toBe(`${REDACTED} ${REDACTED}`);
    expect(redact({ videoUrl: "/private/media", pwd: "short-secret" })).toEqual({
      videoUrl: REDACTED,
      pwd: REDACTED,
    });
    const error = new Error("test");
    error.name = "Bearer short-token";
    expect(buildReport(error, { source: "test" }).name).toBe(`Bearer ${REDACTED}`);
  });
});
