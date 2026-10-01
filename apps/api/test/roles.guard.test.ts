import { Controller, Get, HttpStatus, UseGuards } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants.js";
import { Reflector } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host.js";
import { DECORATORS } from "@nestjs/swagger";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { Role } from "../src/auth/auth.constants.js";
import type { AuthenticatedSession } from "../src/auth/auth.service.js";
import { CandidateOnly } from "../src/auth/candidate-only.decorator.js";
import { Roles, RolesGuard, RolesMetadata } from "../src/auth/roles.guard.js";
import { SessionGuard } from "../src/auth/session.guard.js";
import { ProblemException } from "../src/common/errors/problem.exception.js";
import { createTestApp } from "./helpers.js";

// Contrôleurs de test uniquement (non livrés) : chaque méthode représente une configuration de rôles.
@Controller("test")
@Roles("CANDIDATE")
class ClassLevelController {
  @Get() inherits() {}
  @Get("recruiter") @Roles("RECRUITER") overridden() {}
}

@Controller("test")
@UseGuards(SessionGuard, RolesGuard)
class UndeclaredController {
  @Get() undeclared() {}
  @Get("empty") @Roles() empty() {}
}

const guard = new RolesGuard(new Reflector());

function session(role: Role): AuthenticatedSession {
  return {
    sessionId: "s1",
    user: {
      id: "u1",
      role,
      email: "test@example.com",
      phone: null,
      createdAt: "2026-09-27T00:00:00Z",
    },
  };
}

/** Contexte HTTP simulé : la requête peut porter un rôle « client » que le garde doit ignorer. */
function context(
  controller: object,
  handler: (...args: never[]) => unknown,
  request: Record<string, unknown>,
) {
  return new ExecutionContextHost([request, {}, () => undefined], controller as never, handler);
}

function rejection(run: () => unknown): ProblemException {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ProblemException);
    return error as ProblemException;
  }
  throw new Error("le garde aurait dû refuser la requête");
}

describe("RolesGuard", () => {
  const classProto = ClassLevelController.prototype;
  const undeclaredProto = UndeclaredController.prototype;

  it("sans session (SessionGuard absent ou contourné) : 401 UNAUTHORIZED", () => {
    const error = rejection(() =>
      guard.canActivate(context(ClassLevelController, classProto.inherits, {})),
    );
    expect(error.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    expect(error.code).toBe("UNAUTHORIZED");
  });

  it("rôle autorisé (déclaration de classe) : accès", () => {
    expect(
      guard.canActivate(
        context(ClassLevelController, classProto.inherits, { auth: session("CANDIDATE") }),
      ),
    ).toBe(true);
  });

  it("rôle incorrect : 403 FORBIDDEN, sans révéler les rôles autorisés", () => {
    const error = rejection(() =>
      guard.canActivate(
        context(ClassLevelController, classProto.inherits, { auth: session("RECRUITER") }),
      ),
    );
    expect(error.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(error.code).toBe("FORBIDDEN");
    expect(error.extensions).toEqual({});
    expect(JSON.stringify(error.getResponse())).not.toContain("CANDIDATE");
  });

  it("déclaration de méthode prioritaire sur celle de classe", () => {
    expect(
      guard.canActivate(
        context(ClassLevelController, classProto.overridden, { auth: session("RECRUITER") }),
      ),
    ).toBe(true);
    expect(
      rejection(() =>
        guard.canActivate(
          context(ClassLevelController, classProto.overridden, { auth: session("CANDIDATE") }),
        ),
      ).getStatus(),
    ).toBe(HttpStatus.FORBIDDEN);
  });

  it("route protégée sans rôle déclaré, ou liste vide : refus par défaut (403)", () => {
    for (const handler of [undeclaredProto.undeclared, undeclaredProto.empty]) {
      for (const role of ["CANDIDATE", "RECRUITER"] as const) {
        const error = rejection(() =>
          guard.canActivate(context(UndeclaredController, handler, { auth: session(role) })),
        );
        expect(error.getStatus()).toBe(HttpStatus.FORBIDDEN);
      }
    }
  });

  it("un rôle fourni par le client (corps, paramètres, en-têtes) n'est jamais lu", () => {
    const forged = {
      auth: session("RECRUITER"),
      body: { role: "CANDIDATE" },
      query: { role: "CANDIDATE" },
      headers: { "x-role": "CANDIDATE", role: "CANDIDATE" },
    };
    const error = rejection(() =>
      guard.canActivate(context(ClassLevelController, classProto.inherits, forged)),
    );
    expect(error.getStatus()).toBe(HttpStatus.FORBIDDEN);
  });
});

describe("@CandidateOnly()", () => {
  @Controller("test")
  @CandidateOnly()
  class CandidateController {
    @Get() get() {}
  }

  it("applique SessionGuard puis RolesGuard, dans cet ordre, au niveau de la classe", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, CandidateController)).toEqual([
      SessionGuard,
      RolesGuard,
    ]);
  });

  it("déclare le seul rôle CANDIDATE", () => {
    expect(new Reflector().get(RolesMetadata, CandidateController)).toEqual(["CANDIDATE"]);
  });

  it("documente l'authentification Bearer et les réponses 401 et 403 (OpenAPI)", () => {
    const responses = Reflect.getMetadata(DECORATORS.API_RESPONSE, CandidateController) as Record<
      string,
      unknown
    >;
    expect(Object.keys(responses).sort()).toEqual(["401", "403"]);
    expect(Reflect.getMetadata(DECORATORS.API_SECURITY, CandidateController)).toEqual([
      { bearer: [] },
    ]);
  });
});

describe("filet de sécurité : routes /v1/candidate/* de l'application livrée", () => {
  it("toute route candidat documente Bearer, 401 et 403 (aucune n'existe encore au 3.A.1)", async () => {
    const app = await createTestApp({ databaseUp: true });
    try {
      const document = (await request(app.getHttpServer()).get("/openapi.json").expect(200))
        .body as {
        paths: Record<
          string,
          Record<string, { responses: Record<string, unknown>; security?: unknown }>
        >;
      };
      const unprotected = Object.entries(document.paths)
        .filter(([path]) => path.startsWith("/v1/candidate"))
        .flatMap(([path, operations]) =>
          Object.entries(operations)
            .filter(
              ([, operation]) =>
                !("401" in operation.responses && "403" in operation.responses) ||
                JSON.stringify(operation.security) !== JSON.stringify([{ bearer: [] }]),
            )
            .map(([method]) => `${method.toUpperCase()} ${path}`),
        );
      expect(unprotected).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
