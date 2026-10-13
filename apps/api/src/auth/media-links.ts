import { createHmac, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";

/** Durée de validité d'un lien de fichier (CDC §11 « liens d'accès limités dans le temps »). */
export const MEDIA_LINK_TTL_SECONDS = 3600;
export const MEDIA_LINK_MAX_PATHS = 50;

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/**
 * Adresses de fichiers privés pour lesquelles un lien peut être émis (lecture seule). Le lien n'ouvre aucun
 * droit : la route s'exécute avec la session qui l'a demandé et tous ses contrôles d'accès habituels.
 */
export const MEDIA_LINK_PATHS: readonly RegExp[] = [
  /^\/v1\/candidate\/profile\/(photo|cv)\/content$/,
  new RegExp(`^/v1/candidate/video-cvs/${ID}/(thumbnail|video)$`),
  new RegExp(`^/v1/candidate/companies/${ID}/logo$`),
  new RegExp(`^/v1/candidate/campaigns/${ID}/media/(image|video|thumbnail)$`),
  /^\/v1\/recruiter\/company\/logo$/,
  new RegExp(`^/v1/recruiter/candidates/${ID}/(thumbnail|photo|video)$`),
  new RegExp(`^/v1/recruiter/applications/${ID}/(thumbnail|cv|photo|video)$`),
  new RegExp(`^/v1/recruiter/campaigns/${ID}/media/(image|video|thumbnail)$`),
  new RegExp(`^/v1/(candidate|recruiter)/conversations/${ID}/messages/${ID}/attachment$`),
];

export const isMediaLinkPath = (path: string) =>
  MEDIA_LINK_PATHS.some((pattern) => pattern.test(path));

/**
 * Liens de fichiers privés à durée limitée : `?link=<session>.<expiration>.<signature>`, signature HMAC liée à la
 * session, à la méthode GET et à l'adresse exacte. Utilisé à la place de l'en-tête `Authorization` (images et
 * lecteurs qui ne transmettent pas d'en-tête, mise en cache). Session révoquée ou expirée, compte suspendu :
 * lien refusé aussitôt. Clé : celle des liens de lecture (`media_stream_settings`), avec séparation de domaine.
 */
@Injectable()
export class MediaLinksService {
  private key: Promise<Buffer> | undefined;

  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  /** Horloge (secondes) : remplaçable dans les tests. */
  protected nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }

  async issue(sessionId: string, path: string): Promise<{ url: string; expiresAt: string }> {
    const expires = this.nowSeconds() + MEDIA_LINK_TTL_SECONDS;
    const token = `${sessionId}.${String(expires)}.${await this.sign(sessionId, path, expires)}`;
    return {
      url: `${path}?link=${encodeURIComponent(token)}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  /** Session désignée par un lien valide pour cette adresse ; `null` sinon (jamais de détail). */
  async verify(token: string, path: string): Promise<string | null> {
    const [sessionId, expires, signature] = token.split(".");
    if (
      sessionId === undefined ||
      expires === undefined ||
      signature === undefined ||
      !new RegExp(`^${ID}$`).test(sessionId) ||
      !/^\d{1,12}$/.test(expires) ||
      Number(expires) < this.nowSeconds() ||
      !isMediaLinkPath(path)
    ) {
      return null;
    }
    const expected = Buffer.from(await this.sign(sessionId, path, Number(expires)));
    const given = Buffer.from(signature);
    return given.length === expected.length && timingSafeEqual(given, expected) ? sessionId : null;
  }

  private async sign(sessionId: string, path: string, expires: number): Promise<string> {
    this.key ??= this.pool
      .query<{ signing_key: string }>("SELECT signing_key FROM media_stream_settings")
      .then(({ rows }) => {
        const value = rows[0]?.signing_key;
        if (value === undefined) throw new Error("clé de signature absente");
        return createHmac("sha256", Buffer.from(value, "hex")).update("media-link").digest();
      });
    let key: Buffer;
    try {
      key = await this.key;
    } catch (error) {
      this.key = undefined;
      throw error;
    }
    return createHmac("sha256", key)
      .update(`GET\n${path}\n${sessionId}\n${String(expires)}`)
      .digest("base64url");
  }
}
