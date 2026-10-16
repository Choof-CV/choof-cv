// @ts-check
// Keeps the existing WSL services available throughout a local test session.
import { spawn } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
if (process.platform !== "win32") {
  console.log("WSL keepalive is only required on Windows. Use pnpm dev:up on Linux.");
} else {
  const child = spawn(
    "wsl.exe",
    [
      "-d",
      process.env.CHOOFCV_WSL_DISTRO ?? "Ubuntu-24.04",
      "--cd",
      root,
      "--",
      "bash",
      "-lc",
      "bash scripts/dev-services.sh up && exec tail -f /dev/null",
    ],
    { stdio: "inherit" },
  );
  child.on("error", () => {
    console.error("Unable to start local WSL services");
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    process.exitCode = code ?? 0;
  });
  process.on("SIGINT", () => child.kill());
  process.on("SIGTERM", () => child.kill());
}
