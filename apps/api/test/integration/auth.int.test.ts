import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Parcours d'authentification réel (API + PostgreSQL 18.6 + migrations), sur une base jetable.
// Les identifiants ci-dessous sont des valeurs de test (domaine réservé example.com).

/** Remplace le « pilote journal » : le test lit les codes envoyés. */
class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
  lastCodeFor(to: string): string {
    const message = this.sent.findLast((m) => m.to === to);
    if (!message) {
      throw new Error(`aucun code envoyé à ${to}`);
    }
    return message.code;
  }
}

const CONSENTS = { terms: true, privacy: true, dataProcessing: true };
const PASSWORD = "mot-de-passe-test";

describe("authentification (API + PostgreSQL, Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const register = (body: Record<string, unknown>) =>
    request(server()).post("/v1/auth/register").send(body);
  const verify = (identifier: string, code: string) =>
    request(server()).post("/v1/auth/verify").send({ identifier, code });
  const login = (identifier: string, password: string) =>
    request(server()).post("/v1/auth/login").send({ identifier, password });
  const me = (token: string) =>
    request(server()).get("/v1/auth/me").set("Authorization", `Bearer ${token}`);
  /** Autorise un nouvel envoi immédiat (le délai de 60 s entre deux codes est testé à part). */
  const skipCooldown = (to: string) =>
    sql().query(
      `UPDATE verification_codes SET created_at = created_at - interval '2 minutes',
         expires_at = expires_at - interval '2 minutes'
       WHERE user_id = (SELECT id FROM users WHERE email = $1 OR phone = $1)`,
      [to],
    );

  /** Inscription + vérification : renvoie le jeton de session. */
  const signUp = async (identifier: string, role: string, normalized = identifier) => {
    await register({ role, identifier, password: PASSWORD, consents: CONSENTS }).expect(202);
    const response = await verify(identifier, sender.lastCodeFor(normalized)).expect(200);
    return response.body as { session: { token: string }; user: Record<string, unknown> };
  };

  beforeAll(async () => {
    container = await startPostgres();
    const database = connectionConfig(container);
    await migrate({ direction: "up", count: Number.POSITIVE_INFINITY, database });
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
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await container?.stop();
  });

  describe("parcours complet, pour les deux rôles", () => {
    for (const [role, identifier] of [
      ["CANDIDATE", "candidat.parcours@example.com"],
      ["RECRUITER", "recruteur.parcours@example.com"],
    ] as const) {
      it(`${role} : inscription → code → session → /me → déconnexion → connexion`, async () => {
        const registered = await register({
          role,
          identifier,
          password: PASSWORD,
          consents: CONSENTS,
        }).expect(202);
        expect(registered.body).toEqual({
          verification: {
            channel: "EMAIL",
            destination: `${identifier[0]}***@example.com`,
            expiresInSeconds: 600,
            resendAvailableInSeconds: 60,
          },
        });
        // Le code n'apparaît jamais dans la réponse HTTP.
        const code = sender.lastCodeFor(identifier);
        expect(JSON.stringify(registered.body)).not.toContain(code);

        // Avant vérification : connexion refusée (compte non vérifié).
        const pending = await login(identifier, PASSWORD).expect(403);
        expect(pending.body.code).toBe("ACCOUNT_NOT_VERIFIED");

        const verified = await verify(identifier, code).expect(200);
        const token = verified.body.session.token as string;
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(verified.body.user).toMatchObject({ role, email: identifier, phone: null });

        const profile = await me(token).expect(200);
        expect(profile.body.user).toEqual(verified.body.user);

        await request(server())
          .post("/v1/auth/logout")
          .set("Authorization", `Bearer ${token}`)
          .expect(204);
        const revoked = await me(token).expect(401);
        expect(revoked.body.code).toBe("UNAUTHORIZED");

        const again = await login(identifier.toUpperCase(), PASSWORD).expect(200);
        expect(again.body.user.role).toBe(role);
        await me(again.body.session.token as string).expect(200);
      });
    }

    it("inscription par téléphone marocain : numéro normalisé, canal SMS", async () => {
      const response = await register({
        role: "CANDIDATE",
        identifier: "06 11 22 33 44",
        password: PASSWORD,
        consents: CONSENTS,
      }).expect(202);
      expect(response.body.verification).toMatchObject({
        channel: "SMS",
        destination: "+212*******44",
      });
      const verified = await verify("0611223344", sender.lastCodeFor("+212611223344")).expect(200);
      expect(verified.body.user).toMatchObject({ phone: "+212611223344", email: null });
    });
  });

  describe("stockage sécurisé", () => {
    it("mot de passe haché (scrypt), code et jeton stockés uniquement en empreinte, consentements enregistrés", async () => {
      const { session } = await signUp("stockage@example.com", "CANDIDATE");
      const user = await sql().query<{ password_hash: string; status: string }>(
        "SELECT password_hash, status FROM users WHERE email = 'stockage@example.com'",
      );
      expect(user.rows[0]?.password_hash).toMatch(/^scrypt\$17\$8\$1\$/);
      expect(user.rows[0]?.password_hash).not.toContain(PASSWORD);
      expect(user.rows[0]?.status).toBe("ACTIVE");
      const sessions = await sql().query<{ token_hash: string }>("SELECT token_hash FROM sessions");
      expect(sessions.rows.map((r) => r.token_hash)).not.toContain(session.token);
      const consents = await sql().query<{ consent_type: string; document_version: string }>(
        `SELECT consent_type, document_version FROM user_consents c JOIN users u ON u.id = c.user_id
         WHERE u.email = 'stockage@example.com' ORDER BY consent_type`,
      );
      expect(consents.rows.map((r) => r.consent_type)).toEqual([
        "DATA_PROCESSING",
        "PRIVACY",
        "TERMS",
      ]);
    });
  });

  describe("erreurs et limites", () => {
    it("données invalides : 400 VALIDATION_FAILED avec chemins, sans recopier les valeurs", async () => {
      const response = await register({
        role: "ADMIN",
        identifier: "pas-un-identifiant",
        password: "court",
        consents: { terms: true, privacy: false },
      }).expect(400);
      expect(response.body.code).toBe("VALIDATION_FAILED");
      const paths = (response.body.errors as { path: string }[]).map((e) => e.path).sort();
      expect(paths).toEqual(
        expect.arrayContaining([
          "consents.dataProcessing",
          "consents.privacy",
          "identifier",
          "password",
          "role",
        ]),
      );
      expect(JSON.stringify(response.body)).not.toContain("pas-un-identifiant");
    });

    it("identifiant déjà vérifié : 409 IDENTIFIER_ALREADY_REGISTERED (un compte = un rôle)", async () => {
      await signUp("deja.inscrit@example.com", "CANDIDATE");
      const response = await register({
        role: "RECRUITER",
        identifier: "deja.inscrit@example.com",
        password: PASSWORD,
        consents: CONSENTS,
      }).expect(409);
      expect(response.body.code).toBe("IDENTIFIER_ALREADY_REGISTERED");
    });

    it("mauvais code : 400 avec essais restants ; au-delà de 5 essais : code expiré ; nouveau code accepté", async () => {
      const identifier = "essais@example.com";
      await register({
        role: "CANDIDATE",
        identifier,
        password: PASSWORD,
        consents: CONSENTS,
      }).expect(202);
      const code = sender.lastCodeFor(identifier);
      const wrong = code === "000000" ? "111111" : "000000";
      for (let remaining = 4; remaining >= 0; remaining -= 1) {
        const response = await verify(identifier, wrong).expect(400);
        expect(response.body).toMatchObject({
          code: "VERIFICATION_CODE_INVALID",
          remainingAttempts: remaining,
        });
      }
      const exhausted = await verify(identifier, code).expect(400);
      expect(exhausted.body.code).toBe("VERIFICATION_CODE_EXPIRED");

      await skipCooldown(identifier);
      await request(server()).post("/v1/auth/resend-code").send({ identifier }).expect(202);
      await verify(identifier, sender.lastCodeFor(identifier)).expect(200);
    });

    it("code expiré (10 min) : 400 VERIFICATION_CODE_EXPIRED", async () => {
      const identifier = "expire@example.com";
      await register({
        role: "RECRUITER",
        identifier,
        password: PASSWORD,
        consents: CONSENTS,
      }).expect(202);
      await sql().query(
        `UPDATE verification_codes SET created_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute'
         WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
        [identifier],
      );
      const response = await verify(identifier, sender.lastCodeFor(identifier)).expect(400);
      expect(response.body.code).toBe("VERIFICATION_CODE_EXPIRED");
    });

    it("nouvel envoi : délai de 60 s (429 + retryAfterSeconds), réponse neutre pour un compte inconnu", async () => {
      const identifier = "renvoi@example.com";
      await register({
        role: "CANDIDATE",
        identifier,
        password: PASSWORD,
        consents: CONSENTS,
      }).expect(202);
      const tooSoon = await request(server())
        .post("/v1/auth/resend-code")
        .send({ identifier })
        .expect(429);
      expect(tooSoon.body.code).toBe("TOO_MANY_REQUESTS");
      expect(tooSoon.body.retryAfterSeconds).toBeGreaterThan(0);

      const before = sender.sent.length;
      const unknown = await request(server())
        .post("/v1/auth/resend-code")
        .send({ identifier: "inconnu@example.com" })
        .expect(202);
      expect(unknown.body.verification.destination).toBe("i***@example.com");
      expect(sender.sent.length).toBe(before);
    });

    it("réinscription d'un compte non vérifié : remplace mot de passe et rôle, ancien code invalidé", async () => {
      const identifier = "reinscription@example.com";
      await register({
        role: "CANDIDATE",
        identifier,
        password: PASSWORD,
        consents: CONSENTS,
      }).expect(202);
      const first = sender.lastCodeFor(identifier);
      await skipCooldown(identifier);
      await register({
        role: "RECRUITER",
        identifier,
        password: "nouveau-mot-de-passe",
        consents: CONSENTS,
      }).expect(202);
      const second = sender.lastCodeFor(identifier);
      if (first !== second) {
        await verify(identifier, first).expect(400);
      }
      const verified = await verify(identifier, second).expect(200);
      expect(verified.body.user.role).toBe("RECRUITER");
      await login(identifier, "nouveau-mot-de-passe").expect(200);
    });

    it("connexion : identifiants invalides 401 (même réponse pour un compte inconnu)", async () => {
      await signUp("connexion@example.com", "CANDIDATE");
      const wrong = await login("connexion@example.com", "mauvais-mot-de-passe").expect(401);
      const unknown = await login("personne@example.com", PASSWORD).expect(401);
      expect(wrong.body.code).toBe("INVALID_CREDENTIALS");
      expect(unknown.body.code).toBe("INVALID_CREDENTIALS");
    });

    it("5 échecs de connexion : compte verrouillé 15 min (429), même avec le bon mot de passe", async () => {
      await signUp("verrou@example.com", "RECRUITER");
      for (let i = 0; i < 5; i += 1) {
        await login("verrou@example.com", "mauvais-mot-de-passe").expect(401);
      }
      const locked = await login("verrou@example.com", PASSWORD).expect(429);
      expect(locked.body.code).toBe("TOO_MANY_REQUESTS");
      expect(locked.body.retryAfterSeconds).toBeGreaterThan(14 * 60);
      await sql().query(
        "UPDATE users SET locked_until = now() - interval '1 second' WHERE email = 'verrou@example.com'",
      );
      await login("verrou@example.com", PASSWORD).expect(200);
    });

    it("session : jeton absent, mal formé, inconnu ou expiré → 401", async () => {
      const { session } = await signUp("session@example.com", "CANDIDATE");
      await request(server()).get("/v1/auth/me").expect(401);
      await request(server()).get("/v1/auth/me").set("Authorization", "Basic abc").expect(401);
      await me("x".repeat(43)).expect(401);
      await sql().query(
        "UPDATE sessions SET created_at = now() - interval '31 days', expires_at = now() - interval '1 day'",
      );
      await me(session.token).expect(401);
    });
  });
});
