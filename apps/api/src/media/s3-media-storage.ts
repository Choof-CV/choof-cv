import { createHash, createHmac } from "node:crypto";
import { type MediaStorage, MediaStorageError, STORAGE_KEY_PATTERN } from "./media-storage.js";

export interface S3StorageConfig {
  /** Adresse du service S3, ex. `http://127.0.0.1:8333` (développement local, D-041). */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();

/**
 * Client S3 minimal (PutObject, GetObject, DeleteObject), adressage par chemin, signature AWS Signature
 * Version 4 calculée avec `node:crypto` : aucune dépendance ajoutée. Compatible avec tout service S3 qui
 * accepte SigV4 et l'adressage par chemin (SeaweedFS en développement ; production : D-009, à valider).
 */
export class S3MediaStorage implements MediaStorage {
  constructor(
    private readonly config: S3StorageConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
    private readonly timeoutMs = 30_000,
  ) {}

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const response = await this.send("PUT", key, body, { "content-type": contentType });
    if (!response.ok) throw await failure("put", response);
  }

  async get(key: string): Promise<Buffer | null> {
    const response = await this.send("GET", key);
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) throw await failure("get", response);
    return Buffer.from(await response.arrayBuffer());
  }

  async getRange(key: string, start: number, end: number): Promise<Buffer | null> {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) {
      throw new MediaStorageError("plage d'octets invalide");
    }
    const response = await this.send("GET", key, undefined, {
      range: `bytes=${String(start)}-${String(end)}`,
    });
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (response.status !== 206 && response.status !== 200) throw await failure("get", response);
    const bytes = Buffer.from(await response.arrayBuffer());
    // Service sans prise en charge des plages (200) : découpe locale.
    return response.status === 200 ? bytes.subarray(start, end + 1) : bytes;
  }

  async delete(key: string): Promise<void> {
    const response = await this.send("DELETE", key);
    if (!response.ok && response.status !== 404) throw await failure("delete", response);
    await response.body?.cancel();
  }

  private async send(
    method: "PUT" | "GET" | "DELETE",
    key: string,
    body?: Buffer,
    extraHeaders: Record<string, string> = {},
  ): Promise<Response> {
    if (!STORAGE_KEY_PATTERN.test(key)) {
      throw new MediaStorageError("clé de stockage invalide");
    }
    const url = new URL(
      `${this.config.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(this.config.bucket)}/${key}`,
    );
    const headers = this.sign(method, url, body ?? Buffer.alloc(0), extraHeaders);
    try {
      return await this.fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : new Uint8Array(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new MediaStorageError(
        `stockage injoignable (${error instanceof Error ? error.name : "erreur"})`,
      );
    }
  }

  /** En-têtes signés (SigV4) : `host`, `x-amz-content-sha256`, `x-amz-date` et en-têtes supplémentaires. */
  sign(
    method: string,
    url: URL,
    body: Buffer,
    extraHeaders: Record<string, string> = {},
  ): Record<string, string> {
    const amzDate = this.now()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
    const day = amzDate.slice(0, 8);
    const payloadHash = sha256(body);
    const headers: Record<string, string> = {
      ...Object.fromEntries(Object.entries(extraHeaders).map(([k, v]) => [k.toLowerCase(), v])),
      host: url.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    const names = Object.keys(headers).sort();
    const canonicalHeaders = names
      .map((name) => `${name}:${String(headers[name]).trim()}\n`)
      .join("");
    const signedHeaders = names.join(";");
    const canonicalRequest = [
      method,
      url.pathname,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");
    const scope = `${day}/${this.config.region}/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${this.config.secretAccessKey}`, day), this.config.region), "s3"),
      "aws4_request",
    );
    const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
    return {
      ...headers,
      authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
  }
}

async function failure(operation: string, response: Response): Promise<MediaStorageError> {
  // Code d'erreur S3 seulement (ex. AccessDenied) : jamais le corps complet ni les en-têtes.
  const text = await response.text().catch(() => "");
  const code = /<Code>([A-Za-z]+)<\/Code>/.exec(text)?.[1] ?? "inconnu";
  return new MediaStorageError(`${operation} : HTTP ${String(response.status)} (${code})`);
}
