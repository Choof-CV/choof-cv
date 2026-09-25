import { HttpStatus, NotFoundException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { classify } from "../src/common/errors/problem-details.filter.js";
import {
  buildProblem,
  codeForStatus,
  ErrorCode,
  problemType,
} from "../src/common/errors/problem-details.js";
import { ProblemException } from "../src/common/errors/problem.exception.js";
import { ZodValidationPipe } from "../src/common/validation/zod-validation.pipe.js";

describe("codes d'erreur stables", () => {
  it("associe les statuts connus à un code", () => {
    expect(codeForStatus(400)).toBe(ErrorCode.BAD_REQUEST);
    expect(codeForStatus(404)).toBe(ErrorCode.NOT_FOUND);
    expect(codeForStatus(413)).toBe(ErrorCode.PAYLOAD_TOO_LARGE);
    expect(codeForStatus(503)).toBe(ErrorCode.SERVICE_UNAVAILABLE);
  });

  it("replie les statuts sans code dédié", () => {
    expect(codeForStatus(418)).toBe(ErrorCode.HTTP_ERROR);
    expect(codeForStatus(502)).toBe(ErrorCode.INTERNAL_ERROR);
  });

  it("produit un type URN stable par code", () => {
    expect(problemType(ErrorCode.VALIDATION_FAILED)).toBe("urn:choofcv:problem:validation-failed");
  });
});

describe("buildProblem (RFC 9457)", () => {
  it("contient les membres standard et le code, sans détail libre", () => {
    const problem = buildProblem(404, ErrorCode.NOT_FOUND, {
      instance: "/v1/inconnu",
      requestId: "req-12345678",
    });
    expect(problem).toEqual({
      type: "urn:choofcv:problem:not-found",
      title: "Not Found",
      status: 404,
      code: "NOT_FOUND",
      instance: "/v1/inconnu",
      requestId: "req-12345678",
    });
    expect(problem).not.toHaveProperty("detail");
  });

  it("ne laisse pas une extension écraser un membre standard", () => {
    const problem = buildProblem(503, ErrorCode.SERVICE_UNAVAILABLE, {
      extensions: { status: 200, code: "OK", checks: { database: "down" } },
    });
    expect(problem.status).toBe(503);
    expect(problem.code).toBe("SERVICE_UNAVAILABLE");
    expect(problem["checks"]).toEqual({ database: "down" });
  });
});

describe("classify", () => {
  it("garde le code d'une ProblemException", () => {
    const result = classify(
      new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, { x: 1 }),
    );
    expect(result).toEqual({ status: 409, code: "CONFLICT", extensions: { x: 1 } });
  });

  it("déduit le code d'une HttpException NestJS", () => {
    expect(classify(new NotFoundException())).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("reconnaît une erreur d'analyse du corps (body-parser)", () => {
    const parseError = Object.assign(new SyntaxError("bad json"), {
      status: 400,
      type: "entity.parse.failed",
    });
    expect(classify(parseError)).toMatchObject({ status: 400, code: "BAD_REQUEST" });
  });

  it("transforme toute autre erreur en 500 INTERNAL_ERROR", () => {
    expect(classify(new Error("secret interne"))).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      extensions: {},
    });
    expect(classify({ status: 200 })).toMatchObject({ status: 500 });
  });
});

describe("ZodValidationPipe", () => {
  const pipe = new ZodValidationPipe(z.object({ email: z.email(), age: z.number().int().min(18) }));

  it("renvoie la donnée validée", () => {
    expect(pipe.transform({ email: "a@example.com", age: 30 })).toEqual({
      email: "a@example.com",
      age: 30,
    });
  });

  it("rejette avec VALIDATION_FAILED, chemins et codes, sans recopier les valeurs", () => {
    try {
      pipe.transform({ email: "pas-un-email-prive", age: 12 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ProblemException);
      const problem = error as ProblemException;
      expect(problem.getStatus()).toBe(400);
      expect(problem.code).toBe(ErrorCode.VALIDATION_FAILED);
      expect(problem.extensions["errors"]).toEqual([
        { path: "email", code: "invalid_format" },
        { path: "age", code: "too_small" },
      ]);
      expect(JSON.stringify(problem.extensions)).not.toContain("pas-un-email-prive");
    }
  });
});
