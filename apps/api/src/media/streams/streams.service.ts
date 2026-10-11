import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { ErrorCode } from "../../common/errors/problem-details.js";
import { ProblemException } from "../../common/errors/problem.exception.js";
import { DATABASE_POOL } from "../../database/database.module.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media-storage.js";
import { isStreamRenditions, masterPlaylist, type StreamRendition } from "../video-stream.js";

/** Durée de validité d'un lien de lecture (CDC §11 « liens d'accès limités dans le temps »). */
export const STREAM_LINK_TTL_SECONDS = 3600;
export const HLS_CONTENT_TYPE = "application/vnd.apple.mpegurl";

/** Objet de streaming d'un CV vidéo ou d'une candidature (copie figée). */
export type StreamSource = {
  table: "video_cvs" | "applications" | "professional_campaigns";
  id: string;
};

interface StreamRow {
  stream_key: string;
  stream_size_bytes: string;
  stream_renditions: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);

/**
 * Lecture en streaming adaptatif (HLS). La liste principale est servie par les routes authentifiées existantes,
 * APRÈS leurs contrôles d'accès ; elle désigne les listes par qualité et les morceaux par un lien signé
 * (HMAC, clé propre à la base) valable une heure, lié à un seul objet. Le lecteur n'a donc pas besoin de la
 * session pour les morceaux. Un lien n'est plus servi si l'objet n'est plus référencé (vidéo supprimée).
 */
@Injectable()
export class StreamsService {
  private key: Promise<Buffer> | undefined;

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
  ) {}

  /** Horloge (secondes) : remplaçable dans les tests. */
  protected nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }

  /** Liste principale d'une source dont l'accès vient d'être vérifié par l'appelant ; 404 sans streaming. */
  async master(source: StreamSource): Promise<string> {
    const table = (
      {
        video_cvs: "video_cvs",
        applications: "applications",
        professional_campaigns: "professional_campaigns",
      } as const
    )[source.table];
    const { rows } = await this.pool.query<StreamRow>(
      `SELECT stream_key, stream_size_bytes, stream_renditions FROM ${table}
       WHERE id = $1 AND stream_key IS NOT NULL`,
      [source.id],
    );
    const row = rows[0];
    if (row === undefined || !isStreamRenditions(row.stream_renditions)) throw notFound();
    const token = await this.issue(row.stream_key);
    return masterPlaylist(
      row.stream_renditions,
      (index) => `/v1/streams/${token}/${String(index)}.m3u8`,
    );
  }

  /** Liste d'une qualité (lien signé). */
  async variant(token: string, index: number): Promise<string> {
    const row = await this.resolve(token);
    const rendition: StreamRendition | undefined = (row.stream_renditions as StreamRendition[])[
      index
    ];
    if (rendition === undefined) throw notFound();
    return rendition.playlist;
  }

  /** Octets de l'objet (lien signé), entiers ou par plage. */
  async data(
    token: string,
    range: (size: number) => { start: number; end: number } | null | "unsatisfiable",
  ): Promise<{ bytes: Buffer; size: number; range: { start: number; end: number } | null }> {
    const row = await this.resolve(token);
    if (this.storage === null) {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE);
    }
    const size = Number(row.stream_size_bytes);
    const wanted = range(size);
    if (wanted === "unsatisfiable") throw new ProblemException(416, ErrorCode.HTTP_ERROR, { size });
    let bytes: Buffer | null;
    try {
      bytes =
        wanted === null
          ? await this.storage.get(row.stream_key)
          : await this.storage.getRange(row.stream_key, wanted.start, wanted.end);
    } catch {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE);
    }
    if (bytes === null) throw notFound();
    return { bytes, size, range: wanted };
  }

  // Liens signés.

  async issue(streamKey: string): Promise<string> {
    const id = streamKey.slice(streamKey.indexOf("/") + 1);
    const expires = this.nowSeconds() + STREAM_LINK_TTL_SECONDS;
    const payload = `${id}.${String(expires)}`;
    return `${payload}.${await this.sign(payload)}`;
  }

  /** Objet désigné par un lien valide et encore référencé ; 404 sinon (jamais de détail). */
  private async resolve(token: string): Promise<StreamRow> {
    const [id, expires, signature] = token.split(".");
    if (
      id === undefined ||
      expires === undefined ||
      signature === undefined ||
      !UUID.test(id) ||
      !/^\d{1,12}$/.test(expires) ||
      Number(expires) < this.nowSeconds()
    ) {
      throw notFound();
    }
    const expected = Buffer.from(await this.sign(`${id}.${expires}`));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw notFound();
    const key = `candidate-media/${id}`;
    const { rows } = await this.pool.query<StreamRow>(
      `SELECT stream_key, stream_size_bytes, stream_renditions FROM video_cvs WHERE stream_key = $1
       UNION ALL
       SELECT stream_key, stream_size_bytes, stream_renditions FROM applications WHERE stream_key = $1
       UNION ALL
       SELECT stream_key, stream_size_bytes, stream_renditions FROM professional_campaigns WHERE stream_key = $1
       LIMIT 1`,
      [key],
    );
    const row = rows[0];
    if (row === undefined || !isStreamRenditions(row.stream_renditions)) throw notFound();
    return row;
  }

  private async sign(payload: string): Promise<string> {
    this.key ??= this.pool
      .query<{ signing_key: string }>("SELECT signing_key FROM media_stream_settings")
      .then(({ rows }) => {
        const value = rows[0]?.signing_key;
        if (value === undefined) throw new Error("clé de signature absente");
        return Buffer.from(value, "hex");
      });
    try {
      return createHmac("sha256", await this.key)
        .update(payload)
        .digest("base64url");
    } catch (error) {
      this.key = undefined;
      throw error;
    }
  }
}
