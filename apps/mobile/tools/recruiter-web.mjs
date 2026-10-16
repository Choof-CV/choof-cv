// @ts-check
import { readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const cli = fileURLToPath(new URL("../node_modules/expo/bin/cli", import.meta.url));
const child = spawn(
  process.execPath,
  [cli, "export", "--platform", "web", "--output-dir", ".local/recruiter-web"],
  {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    windowsHide: true,
    stdio: "inherit",
    env: { ...process.env, EXPO_PUBLIC_RECRUITER_WEB: "true", CHOOFCV_WEB_BASE_PATH: "" },
  },
);
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
  if (code !== 0) return;
  const htmlPath = new URL("../.local/recruiter-web/index.html", import.meta.url);
  void readFile(htmlPath, "utf8")
    .then((html) =>
      writeFile(
        htmlPath,
        html
          .replace('<html lang="en">', '<html lang="fr" dir="ltr">')
          .replace("<title>CHOOF CV</title>", "<title>CHOOF CV — Espace recruteur</title>")
          .replace(
            "You need to enable JavaScript to run this app.",
            "Activez JavaScript pour accéder à l’espace recruteur.",
          ),
      ),
    )
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
});
