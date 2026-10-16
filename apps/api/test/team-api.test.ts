import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap/configure-app.js";
import { AuthService } from "../src/restored/auth/auth.service.js";
import { TeamController } from "../src/restored/team/team.controller.js";
import { TeamService } from "../src/restored/team/team.service.js";
import { LocalTeamDelivery } from "../src/restored/team/team-delivery.js";
import { testConfig, LogCapture } from "./helpers.js";

async function cleanupTeamDirectory(directory: string) {
  const target = await realpath(directory);
  if (
    dirname(target) !== (await realpath(tmpdir())) ||
    !basename(target).startsWith("choofcv-team-")
  )
    throw new Error("Unsafe test cleanup");
  await rm(target, { recursive: true, force: true });
}

describe("team API authentication and input boundaries", () => {
  let app: NestExpressApplication;
  const id = randomUUID(),
    userId = randomUUID();
  const team = {
    overview: vi.fn(async () => ({ team: null, received: [] })),
    invite: vi.fn(async () => ({ invitation: { id } })),
    share: vi.fn(async () => ({ shared: true })),
    shares: vi.fn(async () => ({ items: [], nextCursor: null })),
    respond: vi.fn(async () => ({ invitation: { id } })),
    revoke: vi.fn(async () => undefined),
    unshare: vi.fn(async () => undefined),
    resend: vi.fn(async () => ({ invitation: { id } })),
  };
  beforeAll(async () => {
    const config = testConfig();
    const module = await Test.createTestingModule({
      imports: [AppModule.register(config, { logDestination: new LogCapture() })],
      controllers: [TeamController],
      providers: [
        { provide: TeamService, useValue: team },
        {
          provide: AuthService,
          useValue: {
            authenticate: async (token: string) =>
              token === "recruiter" || token === "candidate"
                ? {
                    sessionId: randomUUID(),
                    user: {
                      id: userId,
                      role: token === "recruiter" ? "RECRUITER" : "CANDIDATE",
                      email: "test@choofcv.example",
                      phone: null,
                      createdAt: new Date().toISOString(),
                    },
                  }
                : null,
          },
        },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>({ bufferLogs: true });
    configureApp(app, config);
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  it("protects every route and never accepts a client-selected company", async () => {
    const server = app.getHttpServer();
    await request(server).get("/v1/recruiter/team").expect(401);
    await request(server)
      .get("/v1/recruiter/team")
      .auth("candidate", { type: "bearer" })
      .expect(403);
    expect(team.overview).not.toHaveBeenCalled();
    await request(server)
      .get("/v1/recruiter/team")
      .auth("recruiter", { type: "bearer" })
      .expect(200)
      .expect("Cache-Control", "private, no-store");
    expect(team.overview).toHaveBeenCalledWith(expect.objectContaining({ userId }));
    await request(server)
      .post("/v1/recruiter/team/invitations")
      .auth("recruiter", { type: "bearer" })
      .send({ email: "rh@choofcv.example", companyId: randomUUID() })
      .expect(400);
    await request(server)
      .post("/v1/recruiter/team/invitations")
      .auth("recruiter", { type: "bearer" })
      .send({ email: "invalid" })
      .expect(400);
    expect(team.invite).not.toHaveBeenCalled();
    await request(server)
      .post("/v1/recruiter/team/invitations")
      .auth("recruiter", { type: "bearer" })
      .send({ email: " RH@CHOOFCV.EXAMPLE ", language: "ar" })
      .expect(201);
    expect(team.invite).toHaveBeenCalledWith(expect.objectContaining({ userId }), {
      email: "rh@choofcv.example",
      language: "ar",
    });
  });
  it("validates sharing notes, invitation identifiers and pagination before business operations", async () => {
    const server = app.getHttpServer(),
      call = (path: string) =>
        request(server)
          .post("/v1/recruiter/" + path)
          .auth("recruiter", { type: "bearer" });
    await call("candidates/" + id + "/share")
      .send({ note: "x".repeat(1001) })
      .expect(400);
    await call("candidates/" + id + "/share")
      .send({ note: "Internal", userId: randomUUID() })
      .expect(400);
    expect(team.share).not.toHaveBeenCalled();
    await call("candidates/" + id + "/share")
      .send({ note: " Note " })
      .expect(200);
    expect(team.share).toHaveBeenLastCalledWith(expect.objectContaining({ userId }), id, "Note");
    await call("candidates/" + id + "/share")
      .send({})
      .expect(200);
    expect(team.share).toHaveBeenLastCalledWith(expect.objectContaining({ userId }), id, null);
    await call("team/invitations/not-a-uuid/accept").expect(400);
    expect(team.respond).not.toHaveBeenCalled();
    await call("team/invitations/" + id + "/accept").expect(200);
    expect(team.respond).toHaveBeenCalledWith(expect.objectContaining({ userId }), id, true);
    await request(server)
      .get("/v1/recruiter/team/shares?cursor=invalid")
      .auth("recruiter", { type: "bearer" })
      .expect(400);
    expect(team.shares).not.toHaveBeenCalled();
  });
});

describe("team e-mail delivery", () => {
  let server: Server,
    url: string,
    status = 200;
  const sent: Record<string, unknown>[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on("end", () => {
        sent.push(JSON.parse(body) as Record<string, unknown>);
        res.writeHead(status);
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());
  it("sends a Mailpit message in the requested language with verified-account acceptance instructions", async () => {
    const delivery = new LocalTeamDelivery({
      delivery: "mailpit",
      mailpitUrl: url,
      outboxDirectory: "unused",
    });
    await delivery.send({
      id: randomUUID(),
      to: "rh@choofcv.example",
      companyName: "Test",
      expiresAt: "2026-10-20",
      language: "fr",
    });
    expect(sent.at(-1)?.To).toEqual([{ Email: "rh@choofcv.example" }]);
    expect(sent.at(-1)?.Text).toContain("compte recruteur");
    await delivery.send({
      id: randomUUID(),
      to: "rh@choofcv.example",
      companyName: "Test",
      expiresAt: "2026-10-20",
      language: "ar",
    });
    expect(sent.at(-1)?.Text).toContain("الفريق");
    status = 503;
    await expect(
      delivery.send({
        id: randomUUID(),
        to: "rh@choofcv.example",
        companyName: "Test",
        expiresAt: "2026-10-20",
        language: "fr",
      }),
    ).rejects.toThrow("Team delivery unavailable");
    status = 200;
  });
  it("writes local invitations separately from verification messages", async () => {
    const directory = await mkdtemp(join(tmpdir(), "choofcv-team-"));
    try {
      const delivery = new LocalTeamDelivery({
        delivery: "outbox",
        mailpitUrl: url,
        outboxDirectory: directory,
      });
      const id = randomUUID();
      await delivery.send({
        id,
        to: "rh@choofcv.example",
        companyName: "Test",
        expiresAt: "2026-10-20",
        language: "fr",
      });
      const saved = JSON.parse(
        await readFile(join(directory, "team-" + id + ".json"), "utf8"),
      ) as Record<string, unknown>;
      expect(saved.purpose).toBe("team");
      expect(saved.to).toBe("rh@choofcv.example");
    } finally {
      await cleanupTeamDirectory(directory);
    }
  });
});
