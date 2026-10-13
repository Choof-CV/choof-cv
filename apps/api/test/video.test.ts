import { describe, expect, it } from "vitest";
import { parseRange } from "../src/candidate-profile/candidate-video.service.js";
import { videoCvMetadataSchema } from "../src/candidate-profile/candidate-video.schemas.js";
import { MediaStorageError } from "../src/media/media-storage.js";
import { S3MediaStorage } from "../src/media/s3-media-storage.js";
import { inspectVideo, probeVideo, VIDEO_MAX_BYTES } from "../src/media/video-inspection.js";
import { VerificationVideoProcessor, VideoProcessingError } from "../src/media/video-processor.js";
import { mp4, pdf, png } from "./media-fixtures.js";

const LIMITS = { minDurationSeconds: 30, maxDurationSeconds: 90 };
const ID = "0b6f0f5e-1111-4222-8333-944455556666";

describe("vidéo : conteneur MP4 / MOV lu dans son contenu réel", () => {
  it("MP4 et MOV : type, durée, dimensions d'affichage (rotation appliquée)", () => {
    expect(probeVideo(mp4())).toEqual({
      ok: true,
      value: { mimeType: "video/mp4", durationMs: 45_000, width: 1080, height: 1920, rotation: 0 },
    });
    // Enregistrement iPhone en portrait : piste 1920×1080 avec rotation de 90°.
    expect(probeVideo(mp4({ width: 1920, height: 1080, rotation: 90 }))).toMatchObject({
      ok: true,
      value: { width: 1080, height: 1920, rotation: 90 },
    });
    expect(probeVideo(mp4({ width: 1920, height: 1080, rotation: 270 }))).toMatchObject({
      value: { width: 1080, height: 1920, rotation: 270 },
    });
    expect(probeVideo(mp4({ brand: "qt  " }))).toMatchObject({
      value: { mimeType: "video/quicktime" },
    });
    expect(probeVideo(mp4({ version1: true, durationMs: 61_500 }))).toMatchObject({
      value: { durationMs: 61_500 },
    });
  });

  it("vide, autre format (image, PDF, texte), marque inconnue : refusés", () => {
    expect(probeVideo(Buffer.alloc(0))).toEqual({ ok: false, reason: "empty" });
    for (const bytes of [png(100, 100), pdf(), Buffer.from("pas une vidéo, juste du texte")]) {
      expect(probeVideo(bytes)).toEqual({ ok: false, reason: "unsupported_format" });
    }
    expect(probeVideo(mp4({ brand: "heic", compatibleBrands: ["heic", "mif1"] }))).toEqual({
      ok: false,
      reason: "unsupported_format",
    });
  });

  it("structure invalide : sans moov, sans données, sans piste vidéo, boîte tronquée", () => {
    expect(probeVideo(mp4({ withMoov: false }))).toMatchObject({ reason: "invalid_content" });
    expect(probeVideo(mp4({ mdatBytes: 0 }))).toMatchObject({ reason: "invalid_content" });
    expect(probeVideo(mp4({ handler: "soun" }))).toMatchObject({ reason: "invalid_content" });
    expect(probeVideo(mp4({ durationMs: 0 }))).toMatchObject({ reason: "invalid_content" });
    const truncated = mp4().subarray(0, 200);
    expect(probeVideo(truncated)).toMatchObject({ reason: "invalid_content" });
  });

  it("durée dans les limites configurées (tolérance d'une seconde au-delà du maximum)", () => {
    expect(inspectVideo(mp4({ durationMs: 30_000 }), "video/mp4", "v.mp4", LIMITS).ok).toBe(true);
    expect(inspectVideo(mp4({ durationMs: 90_900 }), "video/mp4", "v.mp4", LIMITS).ok).toBe(true);
    expect(inspectVideo(mp4({ durationMs: 29_999 }), "video/mp4", "v.mp4", LIMITS)).toMatchObject({
      reason: "duration",
    });
    expect(inspectVideo(mp4({ durationMs: 91_001 }), "video/mp4", "v.mp4", LIMITS)).toMatchObject({
      reason: "duration",
    });
    // Limites modifiées par l'administration.
    expect(
      inspectVideo(mp4({ durationMs: 20_000 }), "video/mp4", "v.mp4", {
        minDurationSeconds: 15,
        maxDurationSeconds: 60,
      }).ok,
    ).toBe(true);
  });

  it("exactement 9:16 : autres portraits, paysage et carré refusés ; rotation prise en compte", () => {
    for (const [width, height] of [
      [720, 1280],
      [1080, 1920],
      [360, 640],
    ])
      expect(inspectVideo(mp4({ width, height }), "video/mp4", "v.mp4", LIMITS).ok).toBe(true);
    expect(
      inspectVideo(mp4({ width: 1920, height: 1080, rotation: 90 }), "video/mp4", "v.mp4", LIMITS)
        .ok,
    ).toBe(true);
    for (const [width, height] of [
      [1080, 1440],
      [1080, 1921],
      [720, 1600],
    ])
      expect(inspectVideo(mp4({ width, height }), "video/mp4", "v.mp4", LIMITS)).toMatchObject({
        reason: "orientation",
      });
    expect(
      inspectVideo(mp4({ width: 1920, height: 1080 }), "video/mp4", "v.mp4", LIMITS),
    ).toMatchObject({
      reason: "orientation",
    });
    expect(
      inspectVideo(mp4({ width: 1080, height: 1080 }), "video/mp4", "v.mp4", LIMITS),
    ).toMatchObject({
      reason: "orientation",
    });
  });

  it("type et extension déclarés : famille MP4/MOV ou neutres ; sinon incohérents", () => {
    for (const [mime, name] of [
      ["video/quicktime", "IMG_0001.MOV"],
      ["video/mp4", "video.mp4"],
      ["application/octet-stream", "video"],
      ["video/x-m4v", "clip.m4v"],
    ]) {
      expect(inspectVideo(mp4(), mime, name, LIMITS).ok, `${String(mime)} ${String(name)}`).toBe(
        true,
      );
    }
    expect(inspectVideo(mp4(), "video/mp4", "video.avi", LIMITS)).toMatchObject({
      reason: "type_mismatch",
    });
    expect(inspectVideo(mp4(), "image/png", "video.mp4", LIMITS)).toMatchObject({
      reason: "type_mismatch",
    });
    expect(VIDEO_MAX_BYTES).toBe(100 * 1024 * 1024);
  });
});

describe("lecture partielle (en-tête Range)", () => {
  it("plages valides, bornées, suffixe ; absentes ou mal formées ignorées ; hors fichier refusées", () => {
    expect(parseRange(undefined, 1000)).toBeNull();
    expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=0-1,5-9", 1000)).toBeNull();
    expect(parseRange("items=0-1", 1000)).toBeNull();
    expect(parseRange("bytes=1000-", 1000)).toBe("unsatisfiable");
    expect(parseRange("bytes=5-2", 1000)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 1000)).toBe("unsatisfiable");
  });

  it("client S3 : plage demandée au stockage (206) ; service sans plages (200) découpé localement", async () => {
    const calls: string[] = [];
    const bodies = [
      new Response(Buffer.from("0123"), { status: 206 }),
      new Response(Buffer.from("0123456789"), { status: 200 }),
    ];
    const storage = new S3MediaStorage(
      {
        endpoint: "http://s3.test",
        region: "us-east-1",
        bucket: "b",
        accessKeyId: "A",
        secretAccessKey: "S",
      },
      (_input, init) => {
        calls.push(String((init?.headers as Record<string, string>)["range"]));
        return Promise.resolve(bodies.shift() ?? new Response(null, { status: 500 }));
      },
    );
    const key = `candidate-media/${ID}`;
    expect((await storage.getRange(key, 0, 3))?.toString()).toBe("0123");
    expect((await storage.getRange(key, 2, 5))?.toString()).toBe("2345");
    expect(calls).toEqual(["bytes=0-3", "bytes=2-5"]);
    await expect(storage.getRange(key, 5, 2)).rejects.toBeInstanceOf(MediaStorageError);
  });
});

describe("traitement en arrière-plan (sans fournisseur vidéo)", () => {
  const storageWith = (get: () => Promise<Buffer | null>) => ({
    get,
    put: () => Promise.resolve(),
    getRange: () => Promise.resolve(null),
    delete: () => Promise.resolve(),
  });

  it("vidéo stockée recontrôlée : durée et dimensions", async () => {
    const processor = new VerificationVideoProcessor(storageWith(() => Promise.resolve(mp4())));
    await expect(processor.process({ videoKey: "k" })).resolves.toEqual({
      durationMs: 45_000,
      width: 1080,
      height: 1920,
    });
    const wrongAspect = new VerificationVideoProcessor(
      storageWith(() => Promise.resolve(mp4({ width: 1080, height: 1440 }))),
    );
    await expect(wrongAspect.process({ videoKey: "k" })).rejects.toMatchObject({
      transient: false,
    });
  });

  it("stockage indisponible : échec transitoire ; objet absent ou corrompu : échec définitif", async () => {
    const failing = new VerificationVideoProcessor(
      storageWith(() => Promise.reject(new MediaStorageError("panne"))),
    );
    await expect(failing.process({ videoKey: "k" })).rejects.toMatchObject({ transient: true });
    const missing = new VerificationVideoProcessor(storageWith(() => Promise.resolve(null)));
    await expect(missing.process({ videoKey: "k" })).rejects.toMatchObject({ transient: false });
    const corrupt = new VerificationVideoProcessor(
      storageWith(() => Promise.resolve(Buffer.from("x"))),
    );
    const error = await corrupt.process({ videoKey: "k" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VideoProcessingError);
    expect(error).toMatchObject({ transient: false });
  });
});

describe("métadonnées du CV vidéo", () => {
  it("titre borné, catégorie et compétences en UUID, 10 compétences au plus, sans doublon", () => {
    expect(videoCvMetadataSchema.parse({})).toEqual({
      title: null,
      occupationId: null,
      skillIds: [],
    });
    expect(
      videoCvMetadataSchema.parse({ title: "  Soudeur  ", occupationId: ID, skillIds: [ID] }).title,
    ).toBe("Soudeur");
    const paths = (input: unknown) => {
      const result = videoCvMetadataSchema.safeParse(input);
      return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
    };
    expect(paths({ title: "x".repeat(81) })).toContain("title");
    expect(paths({ title: "a\nb" })).toContain("title");
    expect(paths({ occupationId: "cuisinier" })).toContain("occupationId");
    expect(paths({ skillIds: [ID, ID] })).toContain("skillIds");
    expect(
      paths({
        skillIds: Array.from(
          { length: 11 },
          (_, i) => `0b6f0f5e-1111-4222-8333-9444555566${String(i).padStart(2, "0")}`,
        ),
      }),
    ).toContain("skillIds");
    for (const key of ["candidateId", "userId", "ownerId", "profileOwnerId", "status"]) {
      expect(paths({ [key]: ID }), key).toEqual([""]);
    }
  });
});
