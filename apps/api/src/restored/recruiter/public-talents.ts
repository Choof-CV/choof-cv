import {
  Controller,
  Get,
  Header,
  Headers,
  HttpStatus,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import type pg from "pg";
import { z } from "zod";
import { after } from "../candidate-jobs/candidate-jobs.repository.js";
import { pageOnlyQuerySchema, type PageQuery } from "../candidate-jobs/candidate-jobs.schemas.js";
import { CURSOR_AT, pageSchema, toPage } from "../candidate-jobs/pagination.js";
import { labelled } from "../candidate-profile/candidate-profile.schemas.js";
import { parseRange } from "../candidate-profile/candidate-video.service.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { zodToOpenApi } from "../openapi/openapi.js";

const reference = z.object(labelled);
const talentSchema = z.object({
  id: z.uuid(),
  firstName: z.string(),
  title: z.string(),
  occupation: reference.nullable(),
  city: reference.nullable(),
  durationMs: z.int().positive(),
  width: z.int().positive(),
  height: z.int().positive(),
});
type Talent = z.infer<typeof talentSchema>;
type TalentRow = {
  id: string;
  first_name: string;
  title: string;
  occupation: Talent["occupation"];
  city: Talent["city"];
  duration_ms: number;
  width: number;
  height: number;
  video_key: string;
  video_mime: string;
  video_size_bytes: string;
  cursor_at: string;
  cursor_id: string;
};

// The same predicate protects listing AND every media request, including after withdrawal.
const ELIGIBLE =
  "v.public_listing AND v.status = 'PUBLISHED' AND v.processed_at IS NOT NULL " +
  "AND p.visibility = 'VISIBLE' AND u.status = 'ACTIVE'";
const SELECT =
  "SELECT v.id, p.first_name, v.title, v.duration_ms, v.width, v.height," +
  "v.video_key, v.video_mime, v.video_size_bytes," +
  "CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object('id',o.id,'code',o.code,'labelFr',o.label_fr,'labelAr',o.label_ar) END AS occupation," +
  "CASE WHEN ci.id IS NULL THEN NULL ELSE json_build_object('id',ci.id,'code',ci.code,'labelFr',ci.label_fr,'labelAr',ci.label_ar) END AS city," +
  CURSOR_AT("v.published_at") +
  " AS cursor_at, v.id AS cursor_id " +
  "FROM video_cvs v JOIN candidate_profiles p ON p.user_id=v.user_id JOIN users u ON u.id=v.user_id " +
  "LEFT JOIN occupations o ON o.id=v.occupation_id LEFT JOIN cities ci ON ci.id=p.city_id ";

@Injectable()
export class PublicTalentsRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}
  async search(query: PageQuery): Promise<TalentRow[]> {
    const params: unknown[] = [query.limit + 1];
    let condition = ELIGIBLE;
    if (query.cursor !== undefined) {
      condition +=
        " AND " +
        after("v.published_at", "v.id", query.cursor, (value) => {
          params.push(value);
          return "$" + String(params.length);
        });
    }
    const { rows } = await this.pool.query<TalentRow>(
      SELECT + "WHERE " + condition + " ORDER BY v.published_at DESC, v.id DESC LIMIT $1",
      params,
    );
    return rows;
  }
  async find(id: string): Promise<TalentRow | undefined> {
    const { rows } = await this.pool.query<TalentRow>(SELECT + "WHERE v.id=$1 AND " + ELIGIBLE, [
      id,
    ]);
    return rows[0];
  }
}

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);

@Injectable()
export class PublicTalentsService {
  constructor(
    @Inject(PublicTalentsRepository) private readonly talents: PublicTalentsRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
  ) {}
  async search(query: PageQuery) {
    return toPage(await this.talents.search(query), query.limit, (row): Talent => ({
      id: row.id,
      firstName: row.first_name,
      title: row.title,
      occupation: row.occupation,
      city: row.city,
      durationMs: row.duration_ms,
      width: row.width,
      height: row.height,
    }));
  }
  async video(id: string, rangeHeader: string | undefined) {
    const row = await this.talents.find(id);
    if (row === undefined) throw notFound();
    if (this.storage === null)
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE);
    const size = Number(row.video_size_bytes);
    const range = parseRange(rangeHeader, size);
    if (range === "unsatisfiable") throw new ProblemException(416, ErrorCode.HTTP_ERROR, { size });
    let bytes: Buffer | null;
    try {
      bytes =
        range === null
          ? await this.storage.get(row.video_key)
          : await this.storage.getRange(row.video_key, range.start, range.end);
    } catch {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE);
    }
    if (bytes === null) throw notFound();
    return { bytes, mimeType: row.video_mime, size, range };
  }
}

/** Anonymous video feed. Contact details and private recruiter routes are never included. */
@ApiTags("talents")
@Controller("talents")
export class PublicTalentsController {
  constructor(@Inject(PublicTalentsService) private readonly talents: PublicTalentsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiQuery({ name: "cursor", required: false, schema: { type: "string" } })
  @ApiQuery({
    name: "limit",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: 50 },
  })
  @ApiResponse({ status: 200, schema: zodToOpenApi(pageSchema(talentSchema)) })
  search(@Query(new ZodValidationPipe(pageOnlyQuerySchema)) query: PageQuery) {
    return this.talents.search(query);
  }

  @Get(":videoCvId/video")
  @Header("Cache-Control", "no-store")
  @Header("Accept-Ranges", "bytes")
  @ApiResponse({ status: 200, description: "Video explicitly shared with visitors" })
  @ApiResponse({ status: 206, description: "Requested byte range" })
  @ApiResponse({ status: 404, description: "Video no longer public" })
  async video(
    @Param("videoCvId", ParseUUIDPipe) id: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const content = await this.talents.video(id, range);
    if (content.range !== null) {
      response.status(HttpStatus.PARTIAL_CONTENT);
      response.setHeader(
        "Content-Range",
        "bytes " +
          String(content.range.start) +
          "-" +
          String(content.range.end) +
          "/" +
          String(content.size),
      );
    }
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }
}
