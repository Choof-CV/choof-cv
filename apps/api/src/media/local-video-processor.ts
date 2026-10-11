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
import { packageStream, type RenditionOutput, StreamPackagingError } from "./video-stream.js";

/**
 * Qualités du streaming adaptatif (9:16 exact, largeurs multiples de 18) : seules celles qui ne dépassent pas la
 * vidéo d'origine sont produites. Morceaux de 4 s, une image clé toutes les 4 s (30 images/s).
 */
export const STREAM_LADDER = [
  { width: 360, videoBitrate: "700k" },
  { width: 540, videoBitrate: "1400k" },
  { width: 720, videoBitrate: "2500k" },
] as const;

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
      const stream = await this.stream(directory, source, original.value.width);
      return {
        ...decoded.value,
        media: { video, thumbnail: image, thumbnailWidth: width, thumbnailHeight: height, stream },
      };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  /** Qualités HLS fMP4 (un fichier chacune), regroupées dans un seul objet. */
  private async stream(directory: string, source: string, sourceWidth: number) {
    const rungs = STREAM_LADDER.filter((rung) => rung.width <= sourceWidth);
    const ladder =
      rungs.length > 0
        ? rungs
        : [
            {
              width: Math.max(18, Math.floor(sourceWidth / 18) * 18),
              videoBitrate: STREAM_LADDER[0].videoBitrate,
            },
          ];
    const outputs: RenditionOutput[] = [];
    for (const [index, rung] of ladder.entries()) {
      const height = (rung.width * 16) / 9;
      const playlist = join(directory, `stream-${String(index)}.m3u8`);
      const file = join(directory, `stream-${String(index)}.mp4`);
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
        `scale=${String(rung.width)}:${String(height)},setsar=1`,
        "-c:v",
        "libopenh264",
        "-b:v",
        rung.videoBitrate,
        "-g",
        "120",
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
        "-f",
        "hls",
        "-hls_time",
        "4",
        "-hls_playlist_type",
        "vod",
        "-hls_segment_type",
        "fmp4",
        "-hls_flags",
        "single_file+independent_segments",
        "-hls_segment_filename",
        file,
        "-y",
        playlist,
      ]);
      const [text, bytes] = await Promise.all([readFile(playlist, "utf8"), readFile(file)]);
      outputs.push({ width: rung.width, height, playlist: text, file: bytes });
    }
    try {
      return packageStream(outputs);
    } catch (error) {
      if (error instanceof StreamPackagingError) {
        throw new VideoProcessingError(false, "sortie de streaming invalide");
      }
      throw error;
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
