import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
  });
}
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const secretDigest = (key: string, value: string) =>
  createHmac("sha256", key).update(value).digest("hex");
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  const result = await derive(password, salt);
  return `scrypt$131072$8$1$${salt}$${result.toString("hex")}`;
}
export async function passwordMatches(password: string, hash: string) {
  const parts = hash.split("$");
  // Original Claude app: identical scrypt cost, binary salt, 64-byte base64url key.
  if (
    parts.length === 6 &&
    parts[0] === "scrypt" &&
    parts[1] === "17" &&
    parts[2] === "8" &&
    parts[3] === "1"
  ) {
    const saltText = parts[4] ?? "",
      keyText = parts[5] ?? "";
    if (!/^[A-Za-z0-9_-]{22}$/.test(saltText) || !/^[A-Za-z0-9_-]{86}$/.test(keyText)) return false;
    const salt = Buffer.from(saltText, "base64url"),
      expected = Buffer.from(keyText, "base64url");
    if (
      salt.length !== 16 ||
      expected.length !== 64 ||
      salt.toString("base64url") !== saltText ||
      expected.toString("base64url") !== keyText
    )
      return false;
    const actual = await new Promise<Buffer>((resolve, reject) =>
      scrypt(
        password,
        salt,
        64,
        { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
        (error, result) => (error ? reject(error) : resolve(result)),
      ),
    );
    return timingSafeEqual(actual, expected);
  }
  if (
    parts.length !== 6 ||
    parts[0] !== "scrypt" ||
    parts[1] !== "131072" ||
    parts[2] !== "8" ||
    parts[3] !== "1"
  )
    return false;
  const salt = parts[4],
    expected = parts[5];
  if (!salt || !expected || !/^[a-f0-9]{64}$/.test(expected)) return false;
  const result = await derive(password, salt);
  return timingSafeEqual(result, Buffer.from(expected, "hex"));
}
export function encrypt(key: string, value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(digest(key), "hex"), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(
    ".",
  );
}
export function decrypt(key: string, value: string): unknown {
  const [iv, tag, encrypted] = value.split(".");
  if (!iv || !tag || !encrypted) throw new Error("Invalid ciphertext");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(digest(key), "hex"),
    Buffer.from(iv, "hex"),
  );
  cipher.setAuthTag(Buffer.from(tag, "hex"));
  return JSON.parse(
    Buffer.concat([cipher.update(Buffer.from(encrypted, "hex")), cipher.final()]).toString("utf8"),
  );
}
