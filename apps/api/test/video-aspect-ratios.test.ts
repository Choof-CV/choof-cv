import { readFile, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { inspectVideo, probeVideo } from "../src/restored/media/video-inspection.js";
import { VerificationVideoProcessor } from "../src/restored/media/video-processor.js";
import { LocalVideoProcessor } from "../src/restored/media/local-video-processor.js";
import type { MediaStorage } from "../src/restored/media/media-storage.js";
import { jpeg, mp4 } from "./restored-media-fixtures.js";

const limits = { minDurationSeconds: 30, maxDurationSeconds: 90 };
const videos = [
  {
    label: "portrait",
    width: 1080,
    height: 1920,
    rotation: 0 as const,
    outputWidth: 360,
    outputHeight: 640,
  },
  {
    label: "landscape",
    width: 1920,
    height: 1080,
    rotation: 0 as const,
    outputWidth: 640,
    outputHeight: 360,
  },
  {
    label: "square",
    width: 1080,
    height: 1080,
    rotation: 0 as const,
    outputWidth: 640,
    outputHeight: 640,
  },
  {
    label: "4:3",
    width: 1440,
    height: 1080,
    rotation: 0 as const,
    outputWidth: 640,
    outputHeight: 480,
  },
  {
    label: "ultrawide",
    width: 2560,
    height: 1080,
    rotation: 0 as const,
    outputWidth: 640,
    outputHeight: 270,
  },
  {
    label: "rotated portrait",
    width: 1920,
    height: 1080,
    rotation: 90 as const,
    outputWidth: 360,
    outputHeight: 640,
  },
  {
    label: "odd dimensions",
    width: 1080,
    height: 1921,
    rotation: 0 as const,
    outputWidth: 360,
    outputHeight: 640,
  },
];

function storage(bytes: Buffer): MediaStorage {
  return {
    put: async () => undefined,
    get: async () => bytes,
    getRange: async (_key, start, end) => bytes.subarray(start, end + 1),
    delete: async () => undefined,
  };
}

describe("video proportions across validation and processing", () => {
  it.each(videos)("accepts $label at upload and verification", async (video) => {
    const bytes = mp4(video);
    const inspected = inspectVideo(bytes, "video/mp4", "test.mp4", limits);
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) throw new Error("Valid video rejected");
    const display =
      video.rotation === 90
        ? { width: video.height, height: video.width }
        : { width: video.width, height: video.height };
    expect(inspected.value).toMatchObject(display);
    expect(
      await new VerificationVideoProcessor(storage(bytes)).process({ videoKey: "test" }),
    ).toEqual({ ...display, durationMs: 45_000 });
  });

  it.each(videos)("transcodes $label without forcing portrait output", async (video) => {
    const processor = new LocalVideoProcessor(
      storage(mp4(video)),
      "test-encoder",
      async (_executable, args) => {
        const output = args.at(-1);
        if (!output) throw new Error("Missing encoder output");
        if (args.includes("-vf")) {
          const filter = args[args.indexOf("-vf") + 1];
          expect(filter).toBe(
            "scale=" + video.outputWidth + ":" + video.outputHeight + ",setsar=1",
          );
          await writeFile(output, mp4({ width: video.outputWidth, height: video.outputHeight }));
        } else {
          const input = args[args.indexOf("-i") + 1];
          if (!input) throw new Error("Missing thumbnail source");
          const encoded = probeVideo(await readFile(input));
          if (!encoded.ok) throw new Error("Invalid encoded source");
          await writeFile(output, jpeg(encoded.value.width, encoded.value.height));
        }
      },
    );
    const processed = await processor.process({ videoKey: "test" });
    expect(processed).toMatchObject({
      width: video.outputWidth,
      height: video.outputHeight,
      durationMs: 45_000,
      media: { thumbnailWidth: video.outputWidth, thumbnailHeight: video.outputHeight },
    });
    expect(processed.media?.video.length).toBeGreaterThan(0);
    expect(processed.media?.thumbnail.length).toBeGreaterThan(0);
  });

  it("still rejects invalid content, empty dimensions, incorrect file types and duration", () => {
    expect(inspectVideo(Buffer.alloc(0), "video/mp4", "test.mp4", limits).ok).toBe(false);
    expect(inspectVideo(mp4({ width: 0 }), "video/mp4", "test.mp4", limits).ok).toBe(false);
    expect(inspectVideo(mp4(), "image/jpeg", "test.jpg", limits)).toEqual({
      ok: false,
      reason: "type_mismatch",
    });
    expect(inspectVideo(mp4({ durationMs: 20_000 }), "video/mp4", "test.mp4", limits)).toEqual({
      ok: false,
      reason: "duration",
    });
    expect(inspectVideo(mp4({ durationMs: 95_000 }), "video/mp4", "test.mp4", limits)).toEqual({
      ok: false,
      reason: "duration",
    });
  });
});
