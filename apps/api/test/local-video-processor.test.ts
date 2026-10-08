import { describe, expect, it, vi } from "vitest";
import { LocalVideoProcessor } from "../src/media/local-video-processor.js";
import { VideoProcessingError } from "../src/media/video-processor.js";
import type { MediaStorage } from "../src/media/media-storage.js";
import { mp4 } from "./media-fixtures.js";

const store = (get: MediaStorage["get"]) =>
  ({ get, put: vi.fn(), delete: vi.fn(), getRange: vi.fn() }) as MediaStorage;
describe("local video processor refusal and retry semantics", () => {
  it("rejects missing, invalid and nonportrait objects before encoding", async () => {
    for (const body of [null, Buffer.from("invalid"), mp4({ width: 1280, height: 720 })]) {
      const command = vi.fn();
      await expect(
        new LocalVideoProcessor(
          store(async () => body),
          "ffmpeg",
          command,
        ).process({ videoKey: "test" }),
      ).rejects.toMatchObject({ transient: false });
      expect(command).not.toHaveBeenCalled();
    }
  });
  it("keeps unavailable storage and a missing executable retryable", async () => {
    await expect(
      new LocalVideoProcessor(
        store(async () => {
          throw new Error("private-storage-error");
        }),
        "ffmpeg",
      ).process({ videoKey: "test" }),
    ).rejects.toMatchObject({ transient: true });
    const command = vi.fn(async () => {
      throw Object.assign(new Error("path-secret"), { code: "ENOENT" });
    });
    await expect(
      new LocalVideoProcessor(
        store(async () => mp4()),
        "ffmpeg",
        command,
      ).process({ videoKey: "test" }),
    ).rejects.toMatchObject({ transient: true });
  });
  it("does not expose decoder details or return successful metadata for undecodable media", async () => {
    const command = vi.fn(async () => {
      throw new Error("private decoder error");
    });
    const failure = await new LocalVideoProcessor(
      store(async () => mp4()),
      "ffmpeg",
      command,
    )
      .process({ videoKey: "test" })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(VideoProcessingError);
    expect(failure).toMatchObject({ transient: false });
    expect(String(failure)).not.toContain("private decoder");
  });
});
