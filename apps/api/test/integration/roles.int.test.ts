import { Controller, Get, Module, Post, UseGuards } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { AuthModule } from "../../src/auth/auth.module.js";
import type { AuthenticatedSession } from "../../src/auth/auth.service.js";
import { CandidateOnly } from "../../src/auth/candidate-only.decorator.js";
import { RolesGuard } from "../../src/auth/roles.guard.js";
import { CurrentSession, SessionGuard } from "../../src/auth/session.guard.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Contrôle de rôle réel (sessions en base, PostgreSQL 18.6). Les contrôleurs ci-dessous existent UNIQUEMENT
// dans ce test : aucune route `/v1/candidate/*` n'est livrée par ce sous-lot.

/** Route réservée aux candidats : renvoie le rôle tel que relu côté serveur (jamais celui du client). */
@Controller("candidate/test-probe")
@CandidateOnly()
class CandidateProbeController {
  @Get()
  read(@CurrentSession() session: AuthenticatedSession) {
    return { userId: session.user.id, role: session.user.role };
  }

  /** Reçoit un corps contenant un rôle forgé : le garde décide avant, sur le seul rôle de la session. */
  @Post()
  write(@CurrentSession() session: AuthenticatedSession) {
    return { role: session.user.role };
  }
}

/** Route protégée par RolesGuard sans rôle déclaré : doit être refusée à tous. */
@Controller("test-probe/undeclared")
@UseGuards(SessionGuard, RolesGuard)
class UndeclaredProbeController {
  @Get()
  read() {
    return { reached: true };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [CandidateProbeController, UndeclaredProbeController],
})
class ProbeModule {}

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

const CONSENTS = { terms: true, privacy: true, dataProcessing: true };

describe("contrôle de rôle (API + PostgreSQL, Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const tokens = { candidate: "", recruiter: "" };

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const probe = (token?: string) => {
    const call = request(server()).get("/v1/candidate/test-probe");
    return token === undefined ? call : call.set("Authorization", `Bearer ${token}`);
  };

  /** Compte réel créé par le parcours du Lot 2 (inscription + code) ; renvoie le jeton de session. */
  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER") => {
    await request(server())
      .post("/v1/auth/register")
      .send({ role, identifier, password: "mot-de-passe-test", consents: CONSENTS })
      .expect(202);
    const code = sender.sent.findLast((m) => m.to === identifier)?.code ?? "";
    const verified = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code })
      .expect(200);
    return verified.body.session.token as string;
  };

  beforeAll(async () => {
    container = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(container),
    });
    db = await connect(container);
    app = await createTestApp({
      config: testConfig({
        database: {
          host: container.getHost(),
          port: container.getPort(),
          database: container.getDatabase(),
          user: container.getUsername(),
          password: container.getPassword(),
        },
      }),
      overrides: [{ token: VERIFICATION_SENDER, value: sender }],
      imports: [ProbeModule],
    });
    tokens.candidate = await signUp("candidat.roles@example.com", "CANDIDATE");
    tokens.recruiter = await signUp("recruteur.roles@example.com", "RECRUITER");
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await container?.stop();
  });

  it("sans session : 401 UNAUTHORIZED", async () => {
    const response = await probe().expect(401);
    expect(response.body.code).toBe("UNAUTHORIZED");
    await probe("x".repeat(43)).expect(401);
  });

  it("session CANDIDATE : accès, rôle relu côté serveur", async () => {
    const response = await probe(tokens.candidate).expect(200);
    expect(response.body.role).toBe("CANDIDATE");
  });

  it("session RECRUITER : 403 FORBIDDEN, sans révéler les rôles autorisés", async () => {
    const response = await probe(tokens.recruiter).expect(403);
    expect(response.body).toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(Object.keys(response.body).sort()).toEqual([
      "code",
      "instance",
      "requestId",
      "status",
      "title",
      "type",
    ]);
    // `instance` est le chemin appelé (RFC 9457) ; aucun autre champ ne mentionne de rôle.
    const { instance, ...rest } = response.body as Record<string, unknown>;
    expect(instance).toBe("/v1/candidate/test-probe");
    expect(JSON.stringify(rest)).not.toMatch(/CANDIDATE|RECRUITER|role/i);
  });

  it("un rôle fourni par le client (corps, paramètres, en-têtes) est ignoré", async () => {
    await request(server())
      .post("/v1/candidate/test-probe?role=CANDIDATE")
      .set("Authorization", `Bearer ${tokens.recruiter}`)
      .set("X-Role", "CANDIDATE")
      .send({ role: "CANDIDATE", user: { role: "CANDIDATE" } })
      .expect(403);
  });

  it("route protégée sans rôle déclaré : refusée à tous les rôles (403)", async () => {
    for (const token of [tokens.candidate, tokens.recruiter]) {
      const response = await request(server())
        .get("/v1/test-probe/undeclared")
        .set("Authorization", `Bearer ${token}`)
        .expect(403);
      expect(response.body.code).toBe("FORBIDDEN");
    }
    await request(server()).get("/v1/test-probe/undeclared").expect(401);
  });

  it("rôle relu en base à chaque requête : un changement en base s'applique au jeton existant", async () => {
    const setRole = (role: string) =>
      sql().query("UPDATE users SET role = $1 WHERE email = 'candidat.roles@example.com'", [role]);
    await setRole("RECRUITER");
    try {
      await probe(tokens.candidate).expect(403);
    } finally {
      await setRole("CANDIDATE");
    }
    const restored = await probe(tokens.candidate).expect(200);
    expect(restored.body.role).toBe("CANDIDATE");
  });

  it("OpenAPI : chaque route /v1/candidate/* documente Bearer, 401 et 403, et est réellement protégée", async () => {
    const document = (await request(server()).get("/openapi.json").expect(200)).body as {
      paths: Record<
        string,
        Record<string, { responses: Record<string, unknown>; security?: unknown }>
      >;
    };
    const candidatePaths = Object.entries(document.paths).filter(([path]) =>
      path.startsWith("/v1/candidate/"),
    );
    expect(candidatePaths.length).toBeGreaterThan(0);
    for (const [path, operations] of candidatePaths) {
      for (const [method, operation] of Object.entries(operations)) {
        expect(Object.keys(operation.responses), `${method} ${path}`).toEqual(
          expect.arrayContaining(["401", "403"]),
        );
        expect(operation.security, `${method} ${path}`).toEqual([{ bearer: [] }]);
        const call = (token?: string) => {
          const req = request(server())[method as "get" | "post"](path);
          return token === undefined ? req : req.set("Authorization", `Bearer ${token}`);
        };
        await call().expect(401);
        await call(tokens.recruiter).expect(403);
      }
    }
  });

  it("session révoquée (déconnexion) : 401", async () => {
    await request(server())
      .post("/v1/auth/logout")
      .set("Authorization", `Bearer ${tokens.candidate}`)
      .expect(204);
    const response = await probe(tokens.candidate).expect(401);
    expect(response.body.code).toBe("UNAUTHORIZED");
  });
});
