import { localConsentDocuments, type ConsentDocument } from "./legal-documents.js";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import type pg from "pg";
import { z } from "zod";
import { Database } from "../database/database.js";
import { fail } from "../speed-meetings/service.js";
import { accountSchema, type Account } from "../speed-meetings/model.js";
import { decrypt, digest, encrypt, passwordHash, passwordMatches, secretDigest } from "./crypto.js";
import { messageSchema, type VerificationDelivery, type VerificationMessage } from "./delivery.js";
import { candidateProfileSchema, companyProfileSchema, type Signup } from "./model.js";

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: Account["role"];
  language: "fr" | "ar";
  password_hash: string;
  status: string;
  verified_at: Date | null;
}
interface ChallengeRow {
  id: string;
  user_id: string;
  code_hash: string;
  purpose: string;
  expires_at: Date;
  used_at: Date | null;
  attempts: number;
}
const DUMMY_HASH = `scrypt$131072$8$1$${"0".repeat(32)}$${"0".repeat(64)}`;

export class IdentityService {
  constructor(
    readonly db: Database,
    private readonly key: string,
    private readonly delivery: VerificationDelivery,
    private readonly now: () => number = Date.now,
  ) {}
  private at(offset = 0) {
    return new Date(this.now() + offset);
  }
  async throttle(subject: string, limit: number, windowMs = 15 * 60_000) {
    const result = await this.db.pool.query<{ attempts: number; window_at: Date }>(
      `INSERT INTO auth_rate_limits(key_hash,window_at,attempts) VALUES($1,$2,1)
       ON CONFLICT(key_hash) DO UPDATE SET
       attempts=CASE WHEN auth_rate_limits.window_at <= $3 THEN 1 ELSE auth_rate_limits.attempts+1 END,
       window_at=CASE WHEN auth_rate_limits.window_at <= $3 THEN $2 ELSE auth_rate_limits.window_at END RETURNING attempts,window_at`,
      [secretDigest(this.key, subject), this.at(), this.at(-windowMs)],
    );
    if (result.rows[0] && result.rows[0].attempts > limit) {
      const seconds = Math.max(
        1,
        Math.ceil((result.rows[0].window_at.getTime() + windowMs - this.now()) / 1000),
      );
      throw new ProblemException(429, ErrorCode.TOO_MANY_REQUESTS, {
        reason: "AUTH_RATE_LIMIT",
        retryAfterSeconds: seconds,
      });
    }
  }
  private async audit(
    client: pg.PoolClient,
    actor: string | null,
    subject: string,
    action: string,
    payload: Record<string, unknown> = {},
  ) {
    await client.query(
      "INSERT INTO identity_audit(id,actor_id,subject_id,action,payload,created_at) VALUES($1,$2,$3,$4,$5,$6)",
      [randomUUID(), actor, subject, action, JSON.stringify(payload), this.at()],
    );
  }
  private async challenge(client: pg.PoolClient, user: UserRow, purpose: "verify" | "reset") {
    const message: VerificationMessage = {
      id: randomUUID(),
      to: user.email,
      purpose,
      code: String(randomInt(0, 1_000_000)).padStart(6, "0"),
      language: user.language,
    };
    await client.query(
      "UPDATE auth_challenges SET used_at=$3 WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL",
      [user.id, purpose, this.at()],
    );
    await client.query(
      "INSERT INTO auth_challenges(id,user_id,purpose,code_hash,expires_at) VALUES($1,$2,$3,$4,$5)",
      [
        message.id,
        user.id,
        purpose,
        secretDigest(this.key, `${message.id}:${message.code}`),
        this.at(10 * 60_000),
      ],
    );
    await client.query("INSERT INTO auth_outbox(id,encrypted_message) VALUES($1,$2)", [
      message.id,
      encrypt(this.key, message),
    ]);
    return message;
  }
  async flushOutbox(id?: string) {
    const records = await this.db.pool.query<{ id: string; encrypted_message: string }>(
      `SELECT o.id,o.encrypted_message FROM auth_outbox o JOIN auth_challenges c ON c.id=o.id
       WHERE o.delivered_at IS NULL AND c.used_at IS NULL AND c.expires_at > $1 ${id ? "AND o.id=$2" : ""} LIMIT 50`,
      id ? [this.at(), id] : [this.at()],
    );
    for (const record of records.rows) {
      await this.delivery.send(messageSchema.parse(decrypt(this.key, record.encrypted_message)));
      await this.db.pool.query(
        "UPDATE auth_outbox SET delivered_at=$2,encrypted_message='' WHERE id=$1",
        [record.id, this.at()],
      );
    }
  }
  private async dispatch(message: VerificationMessage | null) {
    if (message) {
      try {
        await this.flushOutbox(message.id);
      } catch {
        /* Encrypted outbox is retried by the scheduler. */
      }
    }
    return { accepted: true, challengeId: message?.id ?? randomUUID(), expiresInSeconds: 600 };
  }
  async signup(
    input: Signup,
    documents: ConsentDocument[] = localConsentDocuments(input.language).items,
  ) {
    await this.throttle(`signup:${input.email}`, 5);
    const hash = await passwordHash(input.password);
    const message = await this.db.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `identity:${input.email}`,
      ]);
      let user = (
        await client.query<UserRow>("SELECT * FROM users WHERE email=$1 FOR UPDATE", [input.email])
      ).rows[0];
      if (user?.verified_at || user?.status === "suspended") return null;
      if (!user) {
        const id = randomUUID();
        user = (
          await client.query<UserRow>(
            "INSERT INTO users(id,email,password_hash,role,name,language) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
            [id, input.email, hash, input.role, input.name, input.language],
          )
        ).rows[0];
        if (!user) throw new Error("User insert failed");
        await client.query(
          "INSERT INTO user_consents(user_id,terms_version,privacy_version,processing,accepted_at,document_snapshots) VALUES($1,$2,$3,true,$4,$5)",
          [id, input.termsVersion, input.privacyVersion, this.at(), JSON.stringify(documents)],
        );
        await client.query(
          input.role === "candidate"
            ? "INSERT INTO candidate_profiles(user_id) VALUES($1)"
            : "INSERT INTO companies(owner_id) VALUES($1)",
          [id],
        );
        await this.audit(client, id, id, "registered");
      }
      return this.challenge(client, user, "verify");
    });
    return this.dispatch(message);
  }
  async requestCode(email: string, purpose: "verify" | "reset") {
    await this.throttle(`${purpose}:${email}`, 5);
    const message = await this.db.transaction(async (client) => {
      const user = (
        await client.query<UserRow>("SELECT * FROM users WHERE email=$1 FOR UPDATE", [email])
      ).rows[0];
      if (
        !user ||
        user.status !== "active" ||
        (purpose === "verify" && user.verified_at) ||
        (purpose === "reset" && !user.verified_at)
      )
        return null;
      return this.challenge(client, user, purpose);
    });
    return this.dispatch(message);
  }
  private async consume(
    challengeId: string,
    code: string,
    purpose: "verify" | "reset",
    password?: string,
  ) {
    await this.throttle(`code:${challengeId}`, 10);
    const hash = password === undefined ? undefined : await passwordHash(password);
    const accepted = await this.db.transaction(async (client) => {
      // Lock the user before the challenge consistently with resend to avoid a deadlock.
      const reference = (
        await client.query<{ user_id: string }>("SELECT user_id FROM auth_challenges WHERE id=$1", [
          challengeId,
        ])
      ).rows[0];
      if (!reference) return false;
      const user = (
        await client.query<UserRow>("SELECT * FROM users WHERE id=$1 FOR UPDATE", [
          reference.user_id,
        ])
      ).rows[0];
      const challenge = (
        await client.query<ChallengeRow>("SELECT * FROM auth_challenges WHERE id=$1 FOR UPDATE", [
          challengeId,
        ])
      ).rows[0];
      if (
        !user ||
        user.status !== "active" ||
        !challenge ||
        challenge.purpose !== purpose ||
        challenge.used_at ||
        challenge.expires_at.getTime() <= this.now() ||
        challenge.attempts >= 5
      )
        return false;
      await client.query("UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1", [
        challengeId,
      ]);
      if (challenge.code_hash !== secretDigest(this.key, `${challengeId}:${code}`)) return false;
      await client.query("UPDATE auth_challenges SET used_at=$2 WHERE id=$1", [
        challengeId,
        this.at(),
      ]);
      if (purpose === "verify")
        await client.query("UPDATE users SET verified_at=$2 WHERE id=$1", [user.id, this.at()]);
      else {
        if (!user.verified_at || !hash) return false;
        await client.query("UPDATE users SET password_hash=$2 WHERE id=$1", [user.id, hash]);
        await client.query("DELETE FROM auth_sessions WHERE user_id=$1", [user.id]);
      }
      await this.audit(
        client,
        user.id,
        user.id,
        purpose === "verify" ? "email_verified" : "password_reset",
      );
      return true;
    });
    if (!accepted) fail(401, "INVALID_OR_EXPIRED_CODE");
    return { ok: true };
  }
  verify(challengeId: string, code: string) {
    return this.consume(challengeId, code, "verify");
  }
  reset(challengeId: string, code: string, password: string) {
    return this.consume(challengeId, code, "reset", password);
  }
  async login(email: string, password: string) {
    await this.throttle(`login:${email}`, 10);
    const found = (await this.db.pool.query<UserRow>("SELECT * FROM users WHERE email=$1", [email]))
      .rows[0];
    const valid = await passwordMatches(password, found?.password_hash ?? DUMMY_HASH);
    if (!found || !valid || !found.verified_at || found.status !== "active")
      fail(401, "INVALID_CREDENTIALS");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = this.at(8 * 60 * 60_000);
    // Recheck the password/status under a user lock so reset cannot race a new session.
    await this.db.transaction(async (client) => {
      const user = (
        await client.query<UserRow>("SELECT * FROM users WHERE id=$1 FOR UPDATE", [found.id])
      ).rows[0];
      if (
        !user ||
        user.password_hash !== found.password_hash ||
        !user.verified_at ||
        user.status !== "active"
      )
        fail(401, "INVALID_CREDENTIALS");
      await client.query("DELETE FROM auth_sessions WHERE user_id=$1 AND expires_at <= $2", [
        user.id,
        this.at(),
      ]);
      const sessions = await client.query<{ total: string }>(
        "SELECT count(*) AS total FROM auth_sessions WHERE user_id=$1",
        [user.id],
      );
      if (Number(sessions.rows[0]?.total) >= 20) fail(429, "SESSION_LIMIT");
      await client.query(
        "INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)",
        [digest(token), user.id, expiresAt],
      );
      await this.audit(client, user.id, user.id, "logged_in");
    });
    return { token, expiresAt, account: await this.authenticate(`Bearer ${token}`) };
  }
  async authenticate(header?: string): Promise<Account> {
    if (!header?.startsWith("Bearer ")) fail(401, "SESSION_REQUIRED");
    const record = (
      await this.db.pool.query(
        `SELECT u.id,u.name,u.role,p.city,p.skills,p.urgent_consent,c.city AS company_city,c.name AS company_name,c.verification_status
       FROM auth_sessions s JOIN users u ON u.id=s.user_id LEFT JOIN candidate_profiles p ON p.user_id=u.id
       LEFT JOIN companies c ON c.owner_id=u.id WHERE s.token_hash=$1 AND s.expires_at > $2 AND u.verified_at IS NOT NULL AND u.status='active'`,
        [digest(header.slice(7)), this.at()],
      )
    ).rows[0];
    if (!record) fail(401, "SESSION_EXPIRED");
    return accountSchema.parse({
      id: record.id,
      name: record.name,
      role: record.role,
      city: record.city ?? record.company_city ?? "",
      skills: record.skills ?? [],
      urgentConsent: record.urgent_consent ?? false,
      companyVerified: record.verification_status === "verified",
      companyName: record.company_name ?? "",
    });
  }
  async logout(header?: string) {
    await this.authenticate(header);
    await this.db.pool.query("DELETE FROM auth_sessions WHERE token_hash=$1", [
      digest(header?.slice(7) ?? ""),
    ]);
    return { ok: true };
  }
  async me(actor: Account) {
    const user = (
      await this.db.pool.query(
        'SELECT id,email,name,role,language,verified_at,created_at AS "createdAt" FROM users WHERE id=$1',
        [actor.id],
      )
    ).rows[0];
    const profile =
      actor.role === "candidate"
        ? (
            await this.db.pool.query(
              'SELECT city,skills,urgent_consent AS "urgentConsent",title FROM candidate_profiles WHERE user_id=$1',
              [actor.id],
            )
          ).rows[0]
        : actor.role === "recruiter"
          ? (
              await this.db.pool.query(
                'SELECT name AS "companyName",city,sector,representative_function AS "representativeFunction",phone,description,verification_status AS "verificationStatus",verification_reason AS "verificationReason" FROM companies WHERE owner_id=$1',
                [actor.id],
              )
            ).rows[0]
          : {};
    return {
      ...user,
      profile,
      consents:
        (
          await this.db.pool.query(
            "SELECT terms_version,privacy_version,processing,accepted_at FROM user_consents WHERE user_id=$1",
            [actor.id],
          )
        ).rows[0] ?? null,
    };
  }
  async candidateProfile(actor: Account, input: z.infer<typeof candidateProfileSchema>) {
    if (actor.role !== "candidate") fail(403, "CANDIDATE_REQUIRED");
    await this.db.transaction(async (client) => {
      await client.query("UPDATE users SET name=$2,language=$3 WHERE id=$1", [
        actor.id,
        input.name,
        input.language,
      ]);
      await client.query(
        "UPDATE candidate_profiles SET city=$2,skills=$3,urgent_consent=$4,title=$5,updated_at=$6 WHERE user_id=$1",
        [
          actor.id,
          input.city,
          JSON.stringify([...new Set(input.skills)]),
          input.urgentConsent,
          input.title,
          this.at(),
        ],
      );
      await this.audit(client, actor.id, actor.id, "candidate_profile_updated", {
        urgentConsent: input.urgentConsent,
      });
    });
    return this.me(actor);
  }
  async companyProfile(actor: Account, input: z.infer<typeof companyProfileSchema>) {
    if (actor.role !== "recruiter") fail(403, "RECRUITER_REQUIRED");
    await this.db.transaction(async (client) => {
      const company = (
        await client.query(
          "SELECT verification_status FROM companies WHERE owner_id=$1 FOR UPDATE",
          [actor.id],
        )
      ).rows[0];
      if (company?.verification_status === "restricted") fail(403, "COMPANY_RESTRICTED");
      await client.query("UPDATE users SET name=$2,language=$3 WHERE id=$1", [
        actor.id,
        input.name,
        input.language,
      ]);
      await client.query(
        "UPDATE companies SET name=$2,city=$3,sector=$4,representative_function=$5,phone=$6,description=$7,verification_status='pending',verification_reason=NULL,verified_by=NULL,verified_at=NULL,updated_at=$8 WHERE owner_id=$1",
        [
          actor.id,
          input.companyName,
          input.city,
          input.sector,
          input.representativeFunction,
          input.phone,
          input.description,
          this.at(),
        ],
      );
      await this.audit(client, actor.id, actor.id, "company_profile_updated");
    });
    return this.me(actor);
  }
  async companies(actor: Account) {
    if (actor.role !== "admin") fail(403, "ADMIN_REQUIRED");
    return (
      await this.db.pool.query(
        "SELECT c.*,u.name AS representative,u.email FROM companies c JOIN users u ON u.id=c.owner_id WHERE u.verified_at IS NOT NULL ORDER BY c.updated_at DESC",
      )
    ).rows;
  }
  async candidates(actor: Account) {
    if (actor.role !== "recruiter" && actor.role !== "admin") return [];
    if (actor.role === "recruiter" && !actor.companyVerified)
      fail(403, "COMPANY_VERIFICATION_REQUIRED");
    const result = await this.db.pool.query(
      "SELECT u.id,u.name,p.city,p.skills,p.urgent_consent FROM users u JOIN candidate_profiles p ON p.user_id=u.id WHERE u.verified_at IS NOT NULL AND u.status='active' ORDER BY u.name",
    );
    return result.rows.map((row) =>
      accountSchema.parse({
        id: row.id,
        name: row.name,
        role: "candidate",
        city: row.city,
        skills: row.skills,
        urgentConsent: row.urgent_consent,
      }),
    );
  }
  async verifyCompany(actor: Account, id: string, status: "verified" | "rejected", reason: string) {
    if (actor.role !== "admin") fail(403, "ADMIN_REQUIRED");
    await this.db.transaction(async (client) => {
      const company = (
        await client.query(
          "SELECT c.* FROM companies c JOIN users u ON u.id=c.owner_id WHERE c.owner_id=$1 AND u.verified_at IS NOT NULL AND u.status='active' FOR UPDATE OF c",
          [id],
        )
      ).rows[0];
      if (!company) fail(404, "COMPANY_NOT_FOUND");
      if (
        !company.name ||
        !company.city ||
        !company.sector ||
        !company.representative_function ||
        !company.phone
      )
        fail(409, "COMPANY_PROFILE_INCOMPLETE");
      await client.query(
        "UPDATE companies SET verification_status=$2,verification_reason=$3,verified_by=$4,verified_at=$5 WHERE owner_id=$1",
        [id, status, reason, actor.id, this.at()],
      );
      await this.audit(client, actor.id, id, "company_verification", { status, reason });
    });
    return { ok: true };
  }
  async createAdmin(
    email: string,
    password: string,
    name: string,
    role: "admin" | "moderator" = "admin",
  ) {
    const hash = await passwordHash(password);
    await this.db.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `identity:${email}`,
      ]);
      if ((await client.query("SELECT id FROM users WHERE email=$1", [email])).rows.length)
        fail(409, "ACCOUNT_ALREADY_EXISTS");
      const id = randomUUID();
      await client.query(
        "INSERT INTO users(id,email,password_hash,role,name,language,verified_at) VALUES($1,$2,$3,$6,$4,'fr',$5)",
        [id, email, hash, name, this.at(), role],
      );
      await this.audit(client, id, id, "admin_bootstrapped");
    });
  }
}
