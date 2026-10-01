import {
  createHash,
  randomBytes,
  randomInt,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/** Paramètres scrypt (recommandation OWASP : N = 2^17, r = 8, p = 1). */
export interface ScryptCost {
  log2N: number;
  r: number;
  p: number;
}
export const DEFAULT_SCRYPT_COST: ScryptCost = { log2N: 17, r: 8, p: 1 };
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function maxmem({ log2N, r }: ScryptCost): number {
  // Mémoire requise par scrypt : 128 × N × r octets, avec une marge.
  return 256 * 2 ** log2N * r;
}

/** Empreinte de mot de passe autoportante : `scrypt$<log2N>$<r>$<p>$<sel>$<empreinte>` (base64url). */
export async function hashPassword(password: string, cost = DEFAULT_SCRYPT_COST): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scrypt(password, salt, KEY_LENGTH, {
    N: 2 ** cost.log2N,
    r: cost.r,
    p: cost.p,
    maxmem: maxmem(cost),
  });
  return [
    "scrypt",
    cost.log2N,
    cost.r,
    cost.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

/** Vérifie un mot de passe en temps constant ; une empreinte mal formée ne correspond jamais. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const [, log2N, r, p, saltText, keyText] = parts;
  const cost = { log2N: Number(log2N), r: Number(r), p: Number(p) };
  if (![cost.log2N, cost.r, cost.p].every((n) => Number.isInteger(n) && n > 0 && n < 64)) {
    return false;
  }
  const expected = Buffer.from(keyText ?? "", "base64url");
  if (expected.length !== KEY_LENGTH) {
    return false;
  }
  const actual = await scrypt(password, Buffer.from(saltText ?? "", "base64url"), KEY_LENGTH, {
    N: 2 ** cost.log2N,
    r: cost.r,
    p: cost.p,
    maxmem: maxmem(cost),
  });
  return timingSafeEqual(actual, expected);
}

/** Empreinte SHA-256 hexadécimale (codes et jetons : secrets à forte entropie ou à usage court). */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Code de vérification à 6 chiffres (générateur cryptographique). */
export function generateVerificationCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/** Empreinte d'un code, liée au compte : le même code pour deux comptes donne deux empreintes. */
export function hashVerificationCode(userId: string, code: string): string {
  return sha256(`${userId}:${code}`);
}

/** Compare deux empreintes hexadécimales en temps constant. */
export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Jeton de session opaque : 256 bits aléatoires (base64url, 43 caractères). */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
