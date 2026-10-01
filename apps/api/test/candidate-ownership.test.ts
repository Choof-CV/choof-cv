import { HttpStatus } from "@nestjs/common";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { Role } from "../src/auth/auth.constants.js";
import {
  type CandidateIdentity,
  candidateIdentityFrom,
  ownedByCandidate,
} from "../src/auth/candidate-ownership.js";
import type { AuthenticatedRequest } from "../src/auth/session.guard.js";
import { ProblemException } from "../src/common/errors/problem.exception.js";
import { createTestApp } from "./helpers.js";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function requestWith(role: Role | null, extra: Record<string, unknown> = {}): AuthenticatedRequest {
  return {
    ...extra,
    ...(role === null
      ? {}
      : {
          auth: {
            sessionId: "s1",
            user: {
              id: ME,
              role,
              email: "t@example.com",
              phone: null,
              createdAt: "2026-09-28T00:00:00Z",
            },
          },
        }),
  } as unknown as AuthenticatedRequest;
}

function rejection(run: () => unknown): ProblemException {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ProblemException);
    return error as ProblemException;
  }
  throw new Error("un refus était attendu");
}

describe("identité du candidat connecté", () => {
  it("session CANDIDATE : identité issue de la session uniquement", () => {
    expect(candidateIdentityFrom(requestWith("CANDIDATE"))).toEqual({
      userId: ME,
      sessionId: "s1",
    });
  });

  it("identifiants forgés (paramètres, requête, corps, en-têtes) : ignorés", () => {
    const forged = requestWith("CANDIDATE", {
      params: { candidateId: OTHER, userId: OTHER },
      query: { candidateId: OTHER },
      body: { candidateId: OTHER, userId: OTHER, ownerUserId: OTHER },
      headers: { "x-candidate-id": OTHER, "x-user-id": OTHER },
    });
    expect(candidateIdentityFrom(forged).userId).toBe(ME);
  });

  it("sans session : 401 ; session RECRUITER : 403", () => {
    expect(rejection(() => candidateIdentityFrom(requestWith(null))).getStatus()).toBe(
      HttpStatus.UNAUTHORIZED,
    );
    const forbidden = rejection(() => candidateIdentityFrom(requestWith("RECRUITER")));
    expect([forbidden.getStatus(), forbidden.code]).toEqual([HttpStatus.FORBIDDEN, "FORBIDDEN"]);
  });
});

describe("contrôle d'appartenance", () => {
  const me: CandidateIdentity = { userId: ME, sessionId: "s1" };
  const ownerOf = (resource: { ownerUserId: string }) => resource.ownerUserId;

  it("ressource du candidat connecté : renvoyée", () => {
    const own = { id: "r1", ownerUserId: ME };
    expect(ownedByCandidate(own, me, ownerOf)).toBe(own);
  });

  it("ressource d'un autre candidat ou inexistante : même refus 404 NOT_FOUND, sans détail", () => {
    const foreign = rejection(() =>
      ownedByCandidate({ id: "r2", ownerUserId: OTHER }, me, ownerOf),
    );
    const missing = rejection(() => ownedByCandidate(null, me, ownerOf));
    const undefinedResource = rejection(() => ownedByCandidate(undefined, me, ownerOf));
    for (const error of [foreign, missing, undefinedResource]) {
      expect([error.getStatus(), error.code, error.extensions]).toEqual([
        HttpStatus.NOT_FOUND,
        "NOT_FOUND",
        {},
      ]);
    }
  });
});

describe("filet de sécurité : routes /v1/candidate/* de l'application livrée", () => {
  it("aucun identifiant de propriétaire accepté dans le chemin ou la requête (candidateId, userId, ownerId…)", async () => {
    const app = await createTestApp({ databaseUp: true });
    try {
      const document = (await request(app.getHttpServer()).get("/openapi.json").expect(200))
        .body as {
        paths: Record<string, Record<string, { parameters?: { name: string }[] }>>;
      };
      const OWNER_PARAM = /^(candidate|user|owner)_?id$/i;
      const offending = Object.entries(document.paths)
        .filter(([path]) => path.startsWith("/v1/candidate"))
        .flatMap(([path, operations]) => [
          ...(/\{(candidate|user|owner)_?id\}/i.test(path) ? [path] : []),
          ...Object.entries(operations).flatMap(([method, operation]) =>
            (operation.parameters ?? [])
              .filter((parameter) => OWNER_PARAM.test(parameter.name))
              .map((parameter) => `${method.toUpperCase()} ${path} ?${parameter.name}`),
          ),
        ]);
      expect(offending).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
