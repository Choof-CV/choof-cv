// Vidéos de DÉMONSTRATION générées (aucune personne réelle) : un CV vidéo vertical 9:16 de 32 s par profil fictif,
// au design noir et blanc de l'application (prénom, métier, compétences, ville), marqué « Profil de démonstration ».
// Produit aussi `demo.json` pour `demo-feed.ts seed`. Polices OFL de l'application (Archivo, IBM Plex Sans).
//
//   node db/recette/demo-videos.ts <dossier de sortie> [chemin de ffmpeg]   (ffmpeg : VIDEO_FFMPEG_PATH par défaut)
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_PROFILES, type DemoProfile } from "./demo-profiles.ts";

const DURATION = 32;
const SCENE = 8;
const WIDTH = 720;
const HEIGHT = 1280;

const mobile = createRequire(
  fileURLToPath(new URL("../../../mobile/package.json", import.meta.url)),
);
const FONT_TITLE = mobile.resolve(
  "@expo-google-fonts/archivo/800ExtraBold/Archivo_800ExtraBold.ttf",
);
const FONT_TEXT = mobile.resolve(
  "@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf",
);

/** Opacité d'une scène [start, start + SCENE[ : fondu d'entrée et de sortie de 0,6 s. */
const fade = (start: number) => {
  const end = start + SCENE;
  return `if(lt(t,${String(start)}),0,if(lt(t,${String(start + 0.6)}),(t-${String(start)})/0.6,if(lt(t,${String(end - 0.6)}),1,if(lt(t,${String(end)}),(${String(end)}-t)/0.6,0))))`;
};

/** Texte lu depuis un fichier (aucun échappement de la description du filtre). */
function text(
  dir: string,
  name: string,
  content: string,
  options: { font: string; size: number; color: string; y: string; alpha?: string; x?: string },
): string {
  const file = join(dir, `${name}.txt`).replace(/\\/g, "/");
  writeFileSync(file, content, "utf8");
  return [
    `drawtext=fontfile='${options.font.replace(/\\/g, "/")}'`,
    `textfile='${file}'`,
    `fontsize=${String(options.size)}`,
    `fontcolor=${options.color}`,
    `x=${options.x ?? "(w-text_w)/2"}`,
    `y=${options.y}`,
    ...(options.alpha === undefined ? [] : [`alpha='${options.alpha}'`]),
  ].join(":");
}

function filters(dir: string, profile: DemoProfile, occupationLabel: string): string {
  const scenes: string[] = [
    // En-tête permanent : marque et mention de démonstration.
    text(dir, "brand", "CHOOF CV", {
      font: FONT_TITLE,
      size: 34,
      color: "white",
      y: "90",
      x: "60",
    }),
    text(dir, "demo", "Profil de démonstration", {
      font: FONT_TEXT,
      size: 26,
      color: "0xA3A3A3",
      y: "136",
      x: "60",
    }),
    // 1. Présentation.
    text(dir, "s1a", "Bonjour, je suis", {
      font: FONT_TEXT,
      size: 44,
      color: "0xBDBDBD",
      y: "(h/2)-150",
      alpha: fade(0),
    }),
    text(dir, "s1b", profile.firstName, {
      font: FONT_TITLE,
      size: 140,
      color: "white",
      y: "(h/2)-70",
      alpha: fade(0),
    }),
    // 2. Métier et expérience.
    text(dir, "s2a", occupationLabel, {
      font: FONT_TITLE,
      size: 66,
      color: "white",
      y: "(h/2)-90",
      alpha: fade(SCENE),
    }),
    text(dir, "s2b", profile.experience, {
      font: FONT_TEXT,
      size: 44,
      color: "0xBDBDBD",
      y: "(h/2)+10",
      alpha: fade(SCENE),
    }),
    // 3. Compétences.
    text(dir, "s3a", "Mes compétences", {
      font: FONT_TEXT,
      size: 40,
      color: "0xBDBDBD",
      y: "(h/2)-200",
      alpha: fade(2 * SCENE),
    }),
    ...profile.skills.map((skill, index) =>
      text(dir, `s3s${String(index)}`, skill, {
        font: FONT_TITLE,
        size: 56,
        color: "white",
        y: `(h/2)-110+${String(index * 96)}`,
        alpha: fade(2 * SCENE),
      }),
    ),
    // 4. Ville et disponibilité.
    text(dir, "s4a", profile.city, {
      font: FONT_TITLE,
      size: 80,
      color: "white",
      y: "(h/2)-90",
      alpha: fade(3 * SCENE),
    }),
    text(dir, "s4b", "Disponible immédiatement", {
      font: FONT_TEXT,
      size: 44,
      color: "0xBDBDBD",
      y: "(h/2)+20",
      alpha: fade(3 * SCENE),
    }),
  ];
  // La barre de progression est celle du lecteur de l'application.
  return scenes.join(",");
}

function main(args: string[]): number {
  const [outArg, ffmpegArg] = args;
  const ffmpeg = ffmpegArg ?? process.env["VIDEO_FFMPEG_PATH"];
  if (outArg === undefined || ffmpeg === undefined) {
    console.error("Usage: node db/recette/demo-videos.ts <dossier de sortie> [chemin de ffmpeg]");
    return 2;
  }
  const out = resolve(outArg);
  mkdirSync(out, { recursive: true });
  const labels: Record<string, string> = {
    DEMO_OCC_DEV: "Développeuse web",
    DEMO_OCC_COMPTA: "Comptable",
    DEMO_OCC_COMMERCIAL: "Commerciale terrain",
    DEMO_OCC_INFIRMIER: "Infirmier",
    DEMO_OCC_RH: "Chargée de recrutement",
    DEMO_OCC_CUISINIER: "Cuisinier",
    DEMO_OCC_ELEC: "Électricien",
    DEMO_OCC_DESIGN: "Designer graphique",
  };
  for (const profile of DEMO_PROFILES) {
    const work = mkdtempSync(join(tmpdir(), "choofcv-demo-"));
    try {
      const result = spawnSync(
        ffmpeg,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "lavfi",
          "-i",
          `color=c=0x0A0A0A:s=${String(WIDTH)}x${String(HEIGHT)}:r=30:d=${String(DURATION)}`,
          "-f",
          "lavfi",
          "-i",
          `anullsrc=channel_layout=stereo:sample_rate=48000`,
          "-vf",
          filters(work, profile, labels[profile.occupation] ?? profile.headline),
          "-t",
          String(DURATION),
          "-c:v",
          "libopenh264",
          "-b:v",
          "1500k",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "64k",
          "-shortest",
          "-movflags",
          "+faststart",
          join(out, profile.file),
        ],
        { stdio: ["ignore", "inherit", "inherit"] },
      );
      if (result.status !== 0) {
        console.error(`échec : ${profile.file}`);
        return 1;
      }
      console.log(`vidéo prête : ${profile.file}`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  writeFileSync(
    join(out, "demo.json"),
    JSON.stringify(
      DEMO_PROFILES.map((profile) => ({
        file: profile.file,
        firstName: profile.firstName,
        lastName: profile.lastName,
        headline: profile.headline,
        title: `${profile.firstName}, ${profile.headline.toLowerCase()}`,
        occupation: profile.occupation,
        city: profile.city,
        skills: profile.skills,
      })),
      null,
      2,
    ),
    "utf8",
  );
  console.log(`demo.json écrit dans ${out}`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
