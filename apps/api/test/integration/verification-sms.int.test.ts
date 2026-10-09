import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  TwilioSmsVerificationSender,
  VERIFICATION_SENDER,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connectionConfig, startPostgres } from "./database.js";

// Inscription par téléphone avec l'envoi SMS de l'application (Twilio, D-060) vers un serveur LOCAL qui imite
// l'API REST de Twilio : vraie requête HTTP, aucun envoi réel. Numéros et identifiants de TEST uniquement.

interface Received {
  path: string;
  authorization: string | undefined;
  form: URLSearchParams;
}

describe("codes de vérification par SMS (Twilio, serveur local d'imitation)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  let fake: Server | undefined;
  const received: Received[] = [];
  let reply = { status: 201, body: { sid: "SM00000000000000000000000000000001" } as unknown };
  const accountSid = `AC${"0".repeat(32)}`;

  beforeAll(async () => {
    fake = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
      req.on("end", () => {
        received.push({
          path: req.url ?? "",
          authorization: req.headers.authorization,
          form: new URLSearchParams(raw),
        });
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) => fake?.listen(0, "127.0.0.1", resolve));
    const apiBase = `http://127.0.0.1:${String((fake.address() as AddressInfo).port)}`;
    postgres = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    app = await createTestApp({
      config: testConfig({
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
      }),
      overrides: [
        {
          token: VERIFICATION_SENDER,
          value: new TwilioSmsVerificationSender(
            { accountSid, authToken: "jeton-de-test", from: "+15005550006" },
            fetch,
            apiBase,
          ),
        },
      ],
    });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
    fake?.close();
  });

  it("inscription par téléphone : le code reçu par SMS vérifie le compte", async () => {
    if (!app) throw new Error("application non démarrée");
    const pending = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .send({
        role: "CANDIDATE",
        identifier: "0600000001",
        password: "mot-de-passe-test",
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    expect(pending.body.verification.channel).toBe("SMS");
    expect(received).toHaveLength(1);
    expect(received[0]?.path).toBe(`/2010-04-01/Accounts/${accountSid}/Messages.json`);
    expect(received[0]?.authorization).toMatch(/^Basic /);
    expect(received[0]?.form.get("To")).toBe("+212600000001");
    const code = /est (\d{6})\./.exec(received[0]?.form.get("Body") ?? "")?.[1];
    expect(code).toMatch(/^\d{6}$/);
    const verified = await request(app.getHttpServer())
      .post("/v1/auth/verify")
      .send({ identifier: "0600000001", code })
      .expect(200);
    expect(verified.body.user).toMatchObject({ role: "CANDIDATE", phone: "+212600000001" });
  });

  it("refus de Twilio (numéro non vérifié d'un compte d'essai) : 503 explicite", async () => {
    if (!app) throw new Error("application non démarrée");
    reply = { status: 400, body: { code: 21608, message: "unverified" } };
    const failed = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .send({
        role: "CANDIDATE",
        identifier: "0600000002",
        password: "mot-de-passe-test",
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(503);
    expect(failed.body.code).toBe("VERIFICATION_DELIVERY_UNAVAILABLE");
  });
});
