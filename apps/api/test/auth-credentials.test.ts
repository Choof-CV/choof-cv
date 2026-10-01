import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema, verifySchema } from "../src/auth/auth.schemas.js";
import {
  generateSessionToken,
  generateVerificationCode,
  hashPassword,
  hashVerificationCode,
  sameHash,
  SESSION_TOKEN_PATTERN,
  sha256,
  verifyPassword,
} from "../src/auth/credentials.js";
import { maskIdentifier, normalizeIdentifier } from "../src/auth/identifier.js";

// Coût scrypt réduit pour les tests unitaires ; l'application utilise le coût par défaut (N = 2^17).
const FAST = { log2N: 10, r: 8, p: 1 };

describe("identifiant : adresse électronique ou téléphone (CDC §6.1)", () => {
  it("adresse : espaces retirés, minuscules", () => {
    expect(normalizeIdentifier("  Candidat.Test@Example.COM ")).toEqual({
      type: "EMAIL",
      value: "candidat.test@example.com",
    });
  });

  it("téléphone marocain national converti en E.164 (+212)", () => {
    for (const raw of ["0612345678", "06 12 34 56 78", "06.12.34.56.78", "07-12-34-56-78"]) {
      expect(normalizeIdentifier(raw)?.value, raw).toMatch(/^\+2126\d{8}$|^\+2127\d{8}$/);
    }
    expect(normalizeIdentifier("0512345678")).toEqual({ type: "PHONE", value: "+212512345678" });
  });

  it("téléphone international (+ ou 00) conservé en E.164", () => {
    expect(normalizeIdentifier("+33 6 12 34 56 78")).toEqual({
      type: "PHONE",
      value: "+33612345678",
    });
    expect(normalizeIdentifier("00212612345678")).toEqual({
      type: "PHONE",
      value: "+212612345678",
    });
  });

  it("refuse ce qui n'est ni une adresse ni un numéro", () => {
    for (const raw of ["", "abc", "a@", "@b.c", "0812345678", "12345", "+0123456789", "06123"]) {
      expect(normalizeIdentifier(raw), raw).toBeNull();
    }
  });

  it("masquage : aucune donnée complète dans les réponses et le journal", () => {
    expect(maskIdentifier({ type: "EMAIL", value: "omar@example.com" })).toBe("o***@example.com");
    expect(maskIdentifier({ type: "PHONE", value: "+212612345678" })).toBe("+212*******78");
  });
});

describe("mot de passe (scrypt, CDC §11)", () => {
  it("empreinte autoportante, salée : deux empreintes du même mot de passe diffèrent", async () => {
    const first = await hashPassword("un mot de passe", FAST);
    const second = await hashPassword("un mot de passe", FAST);
    expect(first).toMatch(/^scrypt\$10\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain("un mot de passe");
  });

  it("vérification : bon mot de passe accepté, mauvais refusé", async () => {
    const stored = await hashPassword("correct horse", FAST);
    expect(await verifyPassword("correct horse", stored)).toBe(true);
    expect(await verifyPassword("correct horsE", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("empreinte mal formée : jamais acceptée", async () => {
    for (const stored of ["", "bcrypt$x", "scrypt$99$8$1$aa$bb", "scrypt$10$8$1$aa$court"]) {
      expect(await verifyPassword("x", stored), stored).toBe(false);
    }
  });

  it("coût par défaut : N = 2^17, r = 8, p = 1", async () => {
    expect(await hashPassword("x")).toMatch(/^scrypt\$17\$8\$1\$/);
  });
});

describe("codes et jetons", () => {
  it("code de vérification : 6 chiffres", () => {
    for (let i = 0; i < 100; i += 1) {
      expect(generateVerificationCode()).toMatch(/^\d{6}$/);
    }
  });

  it("empreinte de code liée au compte, comparaison en temps constant", () => {
    const a = hashVerificationCode("user-a", "123456");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(hashVerificationCode("user-b", "123456"));
    expect(sameHash(a, hashVerificationCode("user-a", "123456"))).toBe(true);
    expect(sameHash(a, hashVerificationCode("user-a", "123457"))).toBe(false);
    expect(sameHash(a, "zz")).toBe(false);
  });

  it("jeton de session : 256 bits base64url, empreinte SHA-256 stockée", () => {
    const token = generateSessionToken();
    expect(token).toMatch(SESSION_TOKEN_PATTERN);
    expect(generateSessionToken()).not.toBe(token);
    expect(sha256(token)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("validation des requêtes", () => {
  const valid = {
    role: "CANDIDATE",
    identifier: "candidat@example.com",
    password: "motdepasse",
    consents: { terms: true, privacy: true, dataProcessing: true },
  };

  it("inscription valide : identifiant normalisé", () => {
    const parsed = registerSchema.parse({ ...valid, identifier: "0612345678" });
    expect(parsed.identifier).toEqual({ type: "PHONE", value: "+212612345678" });
  });

  it("inscription refusée : rôle, identifiant, mot de passe court, consentement manquant", () => {
    const failures = [
      { ...valid, role: "ADMIN" },
      { ...valid, identifier: "pas-un-identifiant" },
      { ...valid, password: "court" },
      { ...valid, consents: { terms: true, privacy: true, dataProcessing: false } },
      { ...valid, consents: { terms: true, privacy: true } },
    ];
    for (const body of failures) {
      expect(registerSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("code : exactement 6 chiffres ; connexion : mot de passe requis", () => {
    expect(verifySchema.safeParse({ identifier: valid.identifier, code: "12345" }).success).toBe(
      false,
    );
    expect(verifySchema.safeParse({ identifier: valid.identifier, code: "12345a" }).success).toBe(
      false,
    );
    expect(verifySchema.safeParse({ identifier: valid.identifier, code: "012345" }).success).toBe(
      true,
    );
    expect(loginSchema.safeParse({ identifier: valid.identifier, password: "" }).success).toBe(
      false,
    );
  });
});
