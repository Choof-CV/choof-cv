import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { MediaStorage } from "./media-storage.js";
import { probeVideo } from "./video-inspection.js";
import {
  VideoProcessingError,
  type ProcessedVideo,
  type VideoProcessor,
} from "./video-processor.js";

const execute = promisify(execFile);
export type VideoCommandRunner = (executable: string, args: string[]) => Promise<void>;
export const runVideoCommand: VideoCommandRunner = async (executable, args) => {
  await execute(executable, args, { timeout: 180_000, maxBuffer: 1024 * 1024, windowsHide: true });
};

/** Real local decode/encode, not a simulated media provider. Uses a separately configured executable. */
export class LocalVideoProcessor implements VideoProcessor {
  constructor(
    private readonly storage: MediaStorage,
    private readonly executable: string,
    private readonly command: VideoCommandRunner = runVideoCommand,
  ) {}

  async process({ videoKey }: { videoKey: string }): Promise<ProcessedVideo> {
    let input: Buffer | null;
    try {
      input = await this.storage.get(videoKey);
    } catch {
      throw new VideoProcessingError(true, "stockage indisponible");
    }
    if (!input) throw new VideoProcessingError(false, "objet vidéo absent");
    const original = probeVideo(input);
    if (!original.ok || original.value.width * 16 !== original.value.height * 9)
      throw new VideoProcessingError(false, "vidéo invalide ou hors format 9:16");
    const directory = await mkdtemp(join(tmpdir(), "choofcv-video-"));
    try {
      const source = join(directory, "source.mp4");
      const output = join(directory, "encoded.mp4");
      const thumbnail = join(directory, "thumbnail.jpg");
      await writeFile(source, input, { mode: 0o600 });
      // Exact 9:16, no cropping/stretching. Bounded playback rendition for mobile connections.
      const width = Math.max(18, Math.min(360, Math.floor(original.value.width / 18) * 18));
      const height = (width * 16) / 9;
      await this.run([
        "-nostdin",
        "-v",
        "error",
        "-i",
        source,
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-vf",
        `scale=${width}:${height},setsar=1`,
        "-c:v",
        "libopenh264",
        "-b:v",
        "1000k",
        "-pix_fmt",
        "yuv420p",
        "-r",
        "30",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-map_metadata",
        "-1",
        "-movflags",
        "+faststart",
        "-y",
        output,
      ]);
      await this.run([
        "-nostdin",
        "-v",
        "error",
        "-i",
        output,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        "-y",
        thumbnail,
      ]);
      const [video, image] = await Promise.all([readFile(output), readFile(thumbnail)]);
      const decoded = probeVideo(video);
      if (
        !decoded.ok ||
        decoded.value.width * 16 !== decoded.value.height * 9 ||
        image.length === 0
      )
        throw new VideoProcessingError(false, "sortie vidéo invalide");
      return {
        ...decoded.value,
        media: { video, thumbnail: image, thumbnailWidth: width, thumbnailHeight: height },
      };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async run(args: string[]): Promise<void> {
    try {
      await this.command(this.executable, args);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Missing tools are operational failures; invalid decodable media is a permanent refusal.
      throw new VideoProcessingError(
        code === "ENOENT" || code === "EACCES",
        "encodage local en échec",
      );
    }
  }
}
