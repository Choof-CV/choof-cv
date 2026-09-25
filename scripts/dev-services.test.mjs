// @ts-check
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildCommand, DEFAULT_WSL_DISTRO } from "./dev-services.mjs";

test("Windows : relais par wsl.exe vers la distribution Ubuntu-24.04, depuis la racine du dépôt", () => {
  const cmd = buildCommand("up", "win32", "C:\\depot");
  assert.equal(cmd.command, "wsl.exe");
  assert.deepEqual(cmd.args, [
    "-d",
    DEFAULT_WSL_DISTRO,
    "--cd",
    "C:\\depot",
    "--",
    "bash",
    "scripts/dev-services.sh",
    "up",
  ]);
});

test("Windows : distribution WSL configurable", () => {
  assert.equal(buildCommand("down", "win32", "C:\\depot", "Autre").args[1], "Autre");
});

test("Linux : bash appelé directement sur le script du dépôt", () => {
  const cmd = buildCommand("down", "linux", "/depot");
  assert.equal(cmd.command, "bash");
  assert.deepEqual(cmd.args.slice(1), ["down"]);
  assert.match(cmd.args[0] ?? "", /scripts[/\\]dev-services\.sh$/);
});

test("action inconnue refusée", () => {
  assert.throws(() => buildCommand("purge", "linux", "/depot"), /Action inconnue/);
});

test("le script shell ne supprime jamais de volume ni d'image et n'utilise pas latest", () => {
  const script = readFileSync(new URL("./dev-services.sh", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
  assert.doesNotMatch(
    script,
    /down\s+(-v|--volumes)|volume\s+(rm|prune)|system\s+prune|image\s+(rm|prune)|--rmi/,
  );
  assert.doesNotMatch(script, /latest/);
  assert.match(script, /compose\.yaml compose\.s3\.yaml compose\.mailpit\.yaml/);
});
