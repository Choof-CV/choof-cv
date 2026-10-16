import { Logger } from "@nestjs/common";
import type pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampaignMediaService } from "../src/restored/campaigns/campaign-media.service.js";
import type { CampaignsService } from "../src/restored/campaigns/campaigns.service.js";
import type { CandidateMediaRepository } from "../src/restored/candidate-profile/candidate-media.repository.js";
import type { CandidateMediaService } from "../src/restored/candidate-profile/candidate-media.service.js";
import type { ApiConfig } from "../src/restored/config/app-config.js";
import type { VideoProcessor } from "../src/restored/media/video-processor.js";
import { jpeg, mp4 } from "./restored-media-fixtures.js";

const id = "00000000-0000-4000-8000-000000000001";
const sourceKey = "candidate-media/00000000-0000-4000-8000-000000000002";
const thumbnailKey = "candidate-media/00000000-0000-4000-8000-000000000003";
const source = () => ({
  campaign_id: id,
  kind: "VIDEO",
  status: "PROCESSING",
  storage_key: sourceKey,
  mime_type: "video/quicktime",
  size_bytes: 10000,
  width: 1080,
  height: 1920,
  duration_ms: 45000,
  thumbnail_key: thumbnailKey as string | null,
  thumbnail_mime: "image/jpeg",
  thumbnail_size_bytes: 100,
  processing_attempts: 1,
});
type QueryResult = { rows: unknown[]; rowCount: number };
type QueryHook = (sql: string, params: unknown[]) => QueryResult | undefined;

function fixture(processor: VideoProcessor, hook: QueryHook = () => undefined) {
  const row = source();
  const statements: { sql: string; params: unknown[] }[] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    statements.push({ sql, params });
    const overridden = hook(sql, params);
    if (overridden) return overridden;
    if (sql.startsWith("SELECT m.status"))
      return { rows: [{ status: "DRAFT", verification_status: "VERIFIED" }], rowCount: 1 };
    if (sql.startsWith("SELECT campaign_id")) return { rows: [{ campaign_id: id }], rowCount: 1 };
    if (sql.includes("SET processing_token=$2"))
      return { rows: [{ ...row, processing_token: params[1] }], rowCount: 1 };
    if (sql.includes("RETURNING campaign_id")) return { rows: [{ campaign_id: id }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const release = vi.fn();
  const pool = { query, connect: async () => ({ query, release }) };
  const files = new Map([
    [sourceKey, mp4()],
    [thumbnailKey, jpeg(540, 960)],
  ]);
  const storage = {
    put: vi.fn(async (key: string, bytes: Buffer) => {
      files.set(key, bytes);
    }),
    get: vi.fn(async (key: string) => files.get(key) ?? null),
    getRange: vi.fn(
      async (key: string, start: number, end: number) =>
        files.get(key)?.subarray(start, end + 1) ?? null,
    ),
    delete: vi.fn(async (key: string) => {
      files.delete(key);
    }),
  };
  const references = {
    markUploadPending: vi.fn(async () => undefined),
    confirmUpload: vi.fn(async () => undefined),
  };
  const cleanup = {
    discard: vi.fn(async (key: string) => {
      files.delete(key);
    }),
    purgeReleased: vi.fn(async () => undefined),
  };
  const service = new CampaignMediaService(
    pool as unknown as pg.Pool,
    { getOwned: async () => ({ id, media: null }) } as unknown as CampaignsService,
    references as unknown as CandidateMediaRepository,
    cleanup as unknown as CandidateMediaService,
    storage,
    processor,
    { backgroundJobsEnabled: false, videoFfmpegPath: "configured-ffmpeg" } as ApiConfig,
  );
  return { row, service, statements, files, storage, references, cleanup, release };
}

afterEach(() => vi.restoreAllMocks());

describe("campaign media storage and worker failure boundaries", () => {
  it("refuses a campaign outside the recruiter company before writing media", async () => {
    const f = fixture({ process: vi.fn() }, (sql) =>
      sql.startsWith("SELECT m.status") ? { rows: [], rowCount: 0 } : undefined,
    );
    const bytes = jpeg(640, 960);
    await expect(
      f.service.replace("other-company", id, {
        file: [
          { buffer: bytes, size: bytes.length, mimetype: "image/jpeg", originalname: "test.jpg" },
        ],
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(f.storage.put).not.toHaveBeenCalled();
    expect(f.references.markUploadPending).not.toHaveBeenCalled();
  });

  it("rechecks draft status after PUT and discards only the new objects if publication won the race", async () => {
    let reads = 0;
    const f = fixture({ process: vi.fn() }, (sql) => {
      if (sql.startsWith("SELECT m.status") && ++reads === 2)
        return { rows: [{ status: "PUBLISHED", verification_status: "VERIFIED" }], rowCount: 1 };
      return undefined;
    });
    const bytes = jpeg(640, 960);
    await expect(
      f.service.replace("owner", id, {
        file: [
          { buffer: bytes, size: bytes.length, mimetype: "image/jpeg", originalname: "test.jpg" },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.files.has(sourceKey)).toBe(true);
    expect(f.files.has(thumbnailKey)).toBe(true);
    expect(f.files.size).toBe(2);
    expect(f.references.confirmUpload).not.toHaveBeenCalled();
    expect(f.statements.some((s) => s.sql === "ROLLBACK")).toBe(true);
    expect(
      f.statements.some((s) => s.sql.startsWith("INSERT INTO professional_campaign_media")),
    ).toBe(false);
  });

  it("persists real encoded output and its generated thumbnail under new private keys", async () => {
    const video = mp4({ width: 360, height: 640, durationMs: 9000 });
    const thumbnail = jpeg(360, 640);
    const processor = {
      process: vi.fn(async () => ({
        width: 360,
        height: 640,
        durationMs: 9000,
        media: { video, thumbnail, thumbnailWidth: 360, thumbnailHeight: 640 },
      })),
    };
    const f = fixture(processor);
    await f.service.processPending(0);
    expect(processor.process).toHaveBeenCalledWith({ videoKey: sourceKey });
    expect(f.storage.put).toHaveBeenCalledTimes(2);
    const update = f.statements.find((s) => s.sql.includes("SET status='READY',storage_key=$4"));
    expect(update?.params.slice(0, 2)).toEqual([id, sourceKey]);
    expect(update?.params.slice(4, 9)).toEqual(["video/mp4", video.length, 360, 640, 9000]);
    expect(update?.params[3]).not.toBe(sourceKey);
    expect(update?.params[9]).not.toBe(thumbnailKey);
    expect(f.references.markUploadPending).toHaveBeenCalledTimes(2);
    expect(f.references.confirmUpload).toHaveBeenCalledTimes(2);
    expect(f.statements.some((s) => s.sql === "COMMIT")).toBe(true);
  });

  it("discards stale worker output after replacement without overwriting the current media", async () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const video = mp4({ width: 360, height: 640 });
    const thumbnail = jpeg(360, 640);
    const f = fixture(
      {
        process: async () => ({
          width: 360,
          height: 640,
          durationMs: 45000,
          media: { video, thumbnail, thumbnailWidth: 360, thumbnailHeight: 640 },
        }),
      },
      (sql) => (sql.includes("RETURNING campaign_id") ? { rows: [], rowCount: 0 } : undefined),
    );
    await f.service.processPending(0);
    expect(f.cleanup.discard).toHaveBeenCalledTimes(2);
    expect(f.references.confirmUpload).not.toHaveBeenCalled();
    expect(f.files.size).toBe(2);
    expect(f.statements.some((s) => s.sql === "ROLLBACK")).toBe(true);
    const write = f.statements.find((s) => s.sql.includes("SET status='READY',storage_key=$4"));
    expect(write?.sql).toContain("storage_key=$2 AND processing_token=$3 AND status='PROCESSING'");
  });

  it("never marks verification-only output ready when a thumbnail was not actually supplied", async () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const f = fixture({ process: async () => ({ width: 1080, height: 1920, durationMs: 45000 }) });
    f.row.thumbnail_key = null;
    await f.service.processPending(0);
    const failed = f.statements.find((s) => s.sql.includes("SET status=$4,processing_token=NULL"));
    expect(failed?.params[3]).toBe("FAILED");
    expect(f.statements.some((s) => s.sql.includes("SET status='READY'"))).toBe(false);
    expect(f.storage.put).not.toHaveBeenCalled();
  });
});
