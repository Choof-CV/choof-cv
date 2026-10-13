import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runVideoCommand, type VideoCommandRunner } from "../src/media/local-video-processor.js";

export const executable =
  process.env["CHOOFCV_TEST_FFMPEG"] ?? process.env["CHOOFCV_TEST_FFMPEG_WSL_PATH"];
export const command: VideoCommandRunner = async (binary, args) => {
  if (process.env["CHOOFCV_TEST_FFMPEG_WSL_PATH"] && process.platform === "win32") {
    const linuxArgs = args.map((arg) =>
      /^[A-Za-z]:\\/.test(arg)
        ? `/mnt/${arg[0]?.toLowerCase()}/${arg.slice(3).replaceAll("\\", "/")}`
        : arg,
    );
    await runVideoCommand("wsl.exe", ["-d", "Ubuntu-24.04", "--", binary, ...linuxArgs]);
  } else await runVideoCommand(binary, args);
};

export async function realVideo(): Promise<Buffer> {
  if (!executable)
    throw new Error(
      "Set CHOOFCV_TEST_FFMPEG or CHOOFCV_TEST_FFMPEG_WSL_PATH to run real video acceptance",
    );
  const directory = await mkdtemp(join(tmpdir(), "choofcv-video-fixture-"));
  try {
    const path = join(directory, "real.mp4");
    await command(executable, [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=720x1280:rate=30",
      "-t",
      "2",
      "-c:v",
      "libopenh264",
      "-b:v",
      "6000k",
      "-pix_fmt",
      "yuv420p",
      "-y",
      path,
    ]);
    return await readFile(path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function decodeVideo(bytes: Buffer): Promise<void> {
  if (!executable) throw new Error("Real encoder required");
  const directory = await mkdtemp(join(tmpdir(), "choofcv-decode-fixture-"));
  try {
    const path = join(directory, "downloaded.mp4");
    await writeFile(path, bytes, { mode: 0o600 });
    await command(executable, ["-nostdin", "-v", "error", "-i", path, "-f", "null", "-"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
