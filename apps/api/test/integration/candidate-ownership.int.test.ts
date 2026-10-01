import { randomUUID } from "node:crypto";
import {
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { AuthModule } from "../../src/auth/auth.module.js";
import { CandidateOnly } from "../../src/auth/candidate-only.decorator.js";
import {
  type CandidateIdentity,
  CurrentCandidate,
  ownedByCandidate,
} from "../../src/auth/candidate-ownership.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connectionConfig, startPostgres } from "./database.js";

// Filet de sécurité « propriété » avec de vraies sessions (PostgreSQL 18.6). Le contrôleur et ses ressources
// (en mémoire, aucune table) existent UNIQUEMENT dans ce test : aucune route candidat n'est livrée.

interface TestResource {
  id: string;
  ownerUserId: string;
  label: string;
}

@Injectable()
class TestResourceStore {
  readonly resources = new Map<string, TestResource>();
}

const ownerOf = (resource: TestResource) => resource.ownerUserId;

/** Modèle de future route candidat : `@CandidateOnly()` + `@CurrentCandidate()` + `ownedByCandidate`. */
@Controller("candidate/test-resources")
@CandidateOnly()
class CandidateResourcesTestController {
  // Injection explicite (le projet n'émet pas les métadonnées de décorateurs).
  constructor(@Inject(TestResourceStore) private readonly store: TestResourceStore) {}

  /** Création : le propriétaire est TOUJOURS le candidat de la session (le corps peut mentir). */
  @Post()
  create(@CurrentCandidate() candidate: CandidateIdentity, @Body() body: { label?: string }) {
    const resource = { id: randomUUID(), ownerUserId: candidate.userId, label: body.label ?? "" };
    this.store.resources.set(resource.id, resource);
    return resource;
  }

  /** Liste : uniquement les ressources du candidat connecté, quels que soient les paramètres. */
  @Get()
  list(@CurrentCandidate() candidate: CandidateIdentity) {
    return {
      items: [...this.store.resources.values()].filter((r) => r.ownerUserId === candidate.userId),
    };
  }

  @Get(":id")
  read(@CurrentCandidate() candidate: CandidateIdentity, @Param("id", ParseUUIDPipe) id: string) {
    return ownedByCandidate(this.store.resources.get(id), candidate, ownerOf);
  }

  /** Modification : seul le libellé change ; un propriétaire fourni par le client est ignoré. */
  @Patch(":id")
  update(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: { label?: string },
  ) {
    const resource = ownedByCandidate(this.store.resources.get(id), candidate, ownerOf);
    resource.label = body.label ?? resource.label;
    return resource;
  }
}

@Module({
  imports: [AuthModule],
  controllers: [CandidateResourcesTestController],
  providers: [TestResourceStore],
})
class OwnershipTestModule {}

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

describe("propriété des ressources candidat (API + PostgreSQL, Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  const sender = new CapturingSender();
  const accounts = {
    alice: { token: "", userId: "" },
    bob: { token: "", userId: "" },
    recruiter: { token: "", userId: "" },
  };

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const as = (token: string) => ({
    get: (path: string) =>
      request(server())
        .get(`/v1/candidate/test-resources${path}`)
        .set("Authorization", `Bearer ${token}`),
    post: (body: object) =>
      request(server())
        .post("/v1/candidate/test-resources")
        .set("Authorization", `Bearer ${token}`)
        .send(body),
    patch: (path: string, body: object) =>
      request(server())
        .patch(`/v1/candidate/test-resources${path}`)
        .set("Authorization", `Bearer ${token}`)
        .send(body),
  });

  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER") => {
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: "mot-de-passe-test",
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const code = sender.sent.findLast((m) => m.to === identifier)?.code ?? "";
    const verified = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code })
      .expect(200);
    return {
      token: verified.body.session.token as string,
      userId: verified.body.user.id as string,
    };
  };

  beforeAll(async () => {
    container = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(container),
    });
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
      imports: [OwnershipTestModule],
    });
    accounts.alice = await signUp("alice.propriete@example.com", "CANDIDATE");
    accounts.bob = await signUp("bob.propriete@example.com", "CANDIDATE");
    accounts.recruiter = await signUp("recruteur.propriete@example.com", "RECRUITER");
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("candidat : crée puis lit sa propre ressource ; propriétaire = compte de la session", async () => {
    const created = await as(accounts.alice.token).post({ label: "ressource alice" }).expect(201);
    expect(created.body.ownerUserId).toBe(accounts.alice.userId);
    const read = await as(accounts.alice.token)
      .get(`/${created.body.id as string}`)
      .expect(200);
    expect(read.body).toEqual(created.body);
  });

  it("ressource d'un autre candidat : 404 identique à une ressource inexistante (aucune fuite)", async () => {
    const bobs = await as(accounts.bob.token).post({ label: "ressource bob" }).expect(201);
    const foreign = await as(accounts.alice.token)
      .get(`/${bobs.body.id as string}`)
      .expect(404);
    const missing = await as(accounts.alice.token).get(`/${randomUUID()}`).expect(404);
    // Seuls `instance` (chemin appelé) et `requestId` diffèrent : même type, titre, statut, code et champs.
    const shape = (body: Record<string, unknown>) => ({
      keys: Object.keys(body).sort(),
      type: body["type"],
      title: body["title"],
      status: body["status"],
      code: body["code"],
    });
    expect(shape(foreign.body)).toEqual(shape(missing.body));
    expect(foreign.body.code).toBe("NOT_FOUND");
    expect(JSON.stringify(foreign.body)).not.toContain("ressource bob");
  });

  it("modification de la ressource d'un autre candidat : 404, ressource inchangée", async () => {
    const bobs = await as(accounts.bob.token).post({ label: "intacte" }).expect(201);
    await as(accounts.alice.token)
      .patch(`/${bobs.body.id as string}`, { label: "piratée", candidateId: accounts.alice.userId })
      .expect(404);
    const still = await as(accounts.bob.token)
      .get(`/${bobs.body.id as string}`)
      .expect(200);
    expect(still.body).toMatchObject({ label: "intacte", ownerUserId: accounts.bob.userId });
  });

  it("candidateId / ownerUserId / userId forgés (corps, paramètres, en-têtes) : le propriétaire effectif ne change jamais", async () => {
    const forged = {
      candidateId: accounts.bob.userId,
      ownerUserId: accounts.bob.userId,
      userId: accounts.bob.userId,
    };
    const created = await request(server())
      .post(`/v1/candidate/test-resources?candidateId=${accounts.bob.userId}`)
      .set("Authorization", `Bearer ${accounts.alice.token}`)
      .set("X-Candidate-Id", accounts.bob.userId)
      .send({ label: "forgée", ...forged })
      .expect(201);
    expect(created.body.ownerUserId).toBe(accounts.alice.userId);

    const patched = await as(accounts.alice.token)
      .patch(`/${created.body.id as string}`, { label: "modifiée", ...forged })
      .expect(200);
    expect(patched.body.ownerUserId).toBe(accounts.alice.userId);
    await as(accounts.bob.token)
      .get(`/${created.body.id as string}`)
      .expect(404);

    const list = await as(accounts.alice.token)
      .get(`?candidateId=${accounts.bob.userId}`)
      .expect(200);
    const owners = new Set(
      (list.body.items as { ownerUserId: string }[]).map((r) => r.ownerUserId),
    );
    expect([...owners]).toEqual([accounts.alice.userId]);
  });

  it("non authentifié : 401 ; recruteur : 403, sur toutes les routes candidat", async () => {
    const id = randomUUID();
    const calls = [
      () => request(server()).get("/v1/candidate/test-resources"),
      () => request(server()).get(`/v1/candidate/test-resources/${id}`),
      () => request(server()).post("/v1/candidate/test-resources").send({ label: "x" }),
      () => request(server()).patch(`/v1/candidate/test-resources/${id}`).send({ label: "x" }),
    ];
    for (const call of calls) {
      expect((await call().expect(401)).body.code).toBe("UNAUTHORIZED");
      const forbidden = await call()
        .set("Authorization", `Bearer ${accounts.recruiter.token}`)
        .expect(403);
      expect(forbidden.body.code).toBe("FORBIDDEN");
    }
  });
});
