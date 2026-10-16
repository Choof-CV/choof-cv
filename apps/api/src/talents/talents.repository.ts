import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { after } from "../candidate-jobs/candidate-jobs.repository.js";
import { CURSOR_AT } from "../candidate-jobs/pagination.js";
import type { VideoCvSubtitles } from "../candidate-profile/candidate-video.schemas.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { TalentsQuery } from "./talents.schemas.js";

type Reference = { id: string; code: string; labelFr: string; labelAr: string };

export interface PublicTalentRow {
  video_cv_id: string;
  video_title: string;
  duration_ms: number;
  width: number;
  height: number;
  video_key: string;
  video_mime: string;
  video_size_bytes: string;
  thumbnail_key: string;
  thumbnail_mime: string;
  has_stream: boolean;
  has_subtitles: boolean;
  occupation: Reference | null;
  video_skills: Reference[];
  published_at: Date;
  first_name: string;
  headline: string | null;
  city: Reference | null;
  availability: "IMMEDIATE" | "FROM_DATE" | null;
  available_from: string | null;
  work_types: ("FULL_TIME" | "PART_TIME" | "INTERNSHIP" | "MISSION")[];
}

const reference = (alias: string) =>
  `json_build_object('id', ${alias}.id, 'code', ${alias}.code, 'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar)`;

/**
 * CV vidéo visible dans le fil public, sans compte. TOUTES les conditions : vidéo PUBLIÉE (traitée, ni refusée ni
 * archivée), partage public choisi par le candidat et non retiré par la modération, profil « visible » (jamais
 * masqué ni « visible après candidature »), compte actif (ni suspendu, ni en suppression). UNE seule définition,
 * utilisée par le fil, la vidéo, la miniature, les sous-titres et le streaming.
 */
export const PUBLICLY_LISTED = (v: string, p: string) => `(${v}.status = 'PUBLISHED'
    AND ${v}.public_listing AND ${v}.public_listing_blocked_at IS NULL
    AND ${p}.visibility = 'VISIBLE'
    AND EXISTS (SELECT 1 FROM users xu WHERE xu.id = ${p}.user_id AND xu.status = 'ACTIVE'))`;

const COLUMNS = `v.id AS video_cv_id, v.title AS video_title, v.duration_ms, v.width, v.height, v.video_key,
    v.video_mime, v.video_size_bytes, v.thumbnail_key, v.thumbnail_mime,
    (v.stream_key IS NOT NULL) AS has_stream, (v.subtitles IS NOT NULL) AS has_subtitles,
    CASE WHEN o.id IS NULL THEN NULL ELSE ${reference("o")} END AS occupation,
    COALESCE((SELECT json_agg(${reference("s")} ORDER BY s.label_fr, s.code)
              FROM video_cv_skills vs JOIN skills s ON s.id = vs.skill_id WHERE vs.video_cv_id = v.id),
             '[]'::json) AS video_skills,
    v.published_at, p.first_name, p.headline,
    CASE WHEN ci.id IS NULL THEN NULL ELSE ${reference("ci")} END AS city,
    p.availability, to_char(p.available_from, 'YYYY-MM-DD') AS available_from, p.work_types`;

const JOINS = `JOIN candidate_profiles p ON p.user_id = v.user_id
    LEFT JOIN occupations o ON o.id = v.occupation_id
    LEFT JOIN cities ci ON ci.id = p.city_id`;

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/** Fil public des CV vidéo (sans compte) : lecture seule, uniquement les vidéos `PUBLICLY_LISTED`. */
@Injectable()
export class TalentsRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async search(query: TalentsQuery): Promise<Paged<PublicTalentRow>[]> {
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = [PUBLICLY_LISTED("v", "p")];
    if (query.cursor !== undefined)
      conditions.push(after("v.published_at", "v.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<PublicTalentRow>>(
      `SELECT ${COLUMNS}, ${CURSOR_AT("v.published_at")} AS cursor_at, v.id AS cursor_id
       FROM video_cvs v ${JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY v.published_at DESC, v.id DESC LIMIT $1`,
      params,
    );
    return rows;
  }

  /** Talent du fil public par l'identifiant de son CV vidéo ; `undefined` s'il n'y est pas (ou plus). */
  async find(videoCvId: string): Promise<PublicTalentRow | undefined> {
    const { rows } = await this.pool.query<PublicTalentRow>(
      `SELECT ${COLUMNS} FROM video_cvs v ${JOINS} WHERE v.id = $1 AND ${PUBLICLY_LISTED("v", "p")}`,
      [videoCvId],
    );
    return rows[0];
  }

  async subtitles(videoCvId: string): Promise<VideoCvSubtitles | null> {
    const { rows } = await this.pool.query<{ subtitles: VideoCvSubtitles | null }>(
      "SELECT subtitles FROM video_cvs WHERE id = $1",
      [videoCvId],
    );
    return rows[0]?.subtitles ?? null;
  }
}
