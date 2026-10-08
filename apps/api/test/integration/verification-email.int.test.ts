import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import type { SmtpConfig } from "../../src/config/app-config.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connectionConfig, startPostgres } from "./database.js";
import { type StartedMailpit, startMailpit } from "./mailpit.js";

// Envoi RÉEL des codes par SMTP (D-058) vers un serveur Mailpit JETABLE, avec l'API et PostgreSQL 18.6 jetables.
// Aucun pilote remplacé : c'est le fournisseur SMTP de l'application qui envoie. Adresses de TEST (choofcv.test).

const PASSWORD = "mot-de-passe-test";
const CONSENTS = { terms: true, privacy: true, dataProcessing: true };

describe("codes de vérification par e-mail (SMTP réel, Mailpit jetable)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let mailpit: StartedMailpit | undefined;
  const apps: NestExpressApplication[] = [];

  const appWith = async (smtp: SmtpConfig, nodeEnv: "test" | "production" = "test") => {
    if (!postgres) throw new Error("base non démarrée");
    const database = connectionConfig(postgres) as ReturnType<typeof testConfig>["database"];
    const app = await createTestApp({ config: testConfig({ database, smtp, nodeEnv }) });
    apps.push(app);
    return app;
  };
  const inbox = () => {
    if (!mailpit) throw new Error("Mailpit non démarré");
    return mailpit;
  };
  const codeIn = (text: string) => /est : (\d{6})/.exec(text)?.[1];

  beforeAll(async () => {
    [postgres, mailpit] = await Promise.all([startPostgres(), startMailpit()]);
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
  }, 180_000);

  afterAll(async () => {
    for (const app of apps) await app.close();
    await Promise.all([postgres?.stop(), mailpit?.container.stop()]);
  });

  it("inscription : le code reçu par e-mail vérifie le compte", async () => {
    const app = await appWith(inbox().smtp);
    const identifier = "candidat.smtp@choofcv.test";
    const pending = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .send({ role: "CANDIDATE", identifier, password: PASSWORD, consents: CONSENTS })
      .expect(202);
    expect(pending.body.verification).toMatchObject({
      channel: "EMAIL",
      destination: "c***@choofcv.test",
    });

    const messages = await inbox().messagesTo(identifier);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.subject).toBe("Votre code de vérification Choof CV");
    const code = codeIn(messages[0]?.text ?? "");
    expect(code).toMatch(/^\d{6}$/);

    const verified = await request(app.getHttpServer())
      .post("/v1/auth/verify")
      .send({ identifier, code })
      .expect(200);
    expect(verified.body.user).toMatchObject({ role: "CANDIDATE", email: identifier });
    expect(typeof verified.body.session.token).toBe("string");
  });

  it("mot de passe oublié : le code reçu par e-mail permet de le changer", async () => {
    const app = await appWith(inbox().smtp);
    const identifier = "candidat.smtp@choofcv.test";
    await request(app.getHttpServer())
      .post("/v1/auth/password/forgot")
      .send({ identifier })
      .expect(202);
    const messages = await inbox().messagesTo(identifier);
    const reset = messages.at(-1);
    expect(reset?.subject).toBe("Réinitialisation de votre mot de passe Choof CV");
    await request(app.getHttpServer())
      .post("/v1/auth/password/reset")
      .send({ identifier, code: codeIn(reset?.text ?? ""), password: "nouveau-mot-de-passe" })
      .expect(204);
    await request(app.getHttpServer())
      .post("/v1/auth/login")
      .send({ identifier, password: "nouveau-mot-de-passe" })
      .expect(200);
  });

  it("serveur SMTP injoignable : 503 VERIFICATION_DELIVERY_UNAVAILABLE, aucun code envoyé", async () => {
    const app = await appWith({ ...inbox().smtp, port: 1 });
    const identifier = "injoignable@choofcv.test";
    const failed = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .send({ role: "CANDIDATE", identifier, password: PASSWORD, consents: CONSENTS })
      .expect(503);
    expect(failed.body.code).toBe("VERIFICATION_DELIVERY_UNAVAILABLE");
    expect(await inbox().messagesTo(identifier)).toEqual([]);
  });

  it("inscription par téléphone sans fournisseur SMS : refusée avant toute création (O-005)", async () => {
    const production = await appWith(inbox().smtp, "production");
    const phone = await request(production.getHttpServer())
      .post("/v1/auth/register")
      .send({
        role: "CANDIDATE",
        identifier: "+212600000001",
        password: PASSWORD,
        consents: CONSENTS,
      })
      .expect(503);
    expect(phone.body.code).toBe("VERIFICATION_DELIVERY_UNAVAILABLE");
    // Le même serveur en production envoie bien par e-mail.
    await request(production.getHttpServer())
      .post("/v1/auth/register")
      .send({
        role: "RECRUITER",
        identifier: "recruteur.smtp@choofcv.test",
        password: PASSWORD,
        consents: CONSENTS,
      })
      .expect(202);
    expect(await inbox().messagesTo("recruteur.smtp@choofcv.test")).toHaveLength(1);
  });
});
