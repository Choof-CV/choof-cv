// Référentiels de DÉMONSTRATION réalistes (métiers, régions, villes, compétences ; français et arabe) pour une démo
// lisible : base de développement `choofcv_dev` UNIQUEMENT. Codes `DEMO_*`, ajout idempotent (rien n'est modifié
// ni supprimé). Les vrais référentiels de production sont importés et validés par Choof CV.
//
//   node --env-file=<.env> db/recette/demo-referentials.ts
import pg from "pg";
import { loadApiConfig } from "../../src/config/app-config.ts";
import {
  DEMO_CITIES,
  DEMO_FAMILIES,
  DEMO_OCCUPATIONS,
  DEMO_PROFILES,
  DEMO_REGIONS,
  DEMO_SKILLS_AR,
} from "./demo-profiles.ts";

const DEV_DATABASE = "choofcv_dev";

async function main(): Promise<number> {
  const config = loadApiConfig();
  if (config.nodeEnv === "production" || config.database.database !== DEV_DATABASE) {
    console.error(
      `Refusé : référentiels de démonstration autorisés uniquement dans ${DEV_DATABASE}.`,
    );
    return 2;
  }
  const db = new pg.Client({ ...config.database, application_name: "choofcv-demo-referentials" });
  await db.connect();
  try {
    await db.query("BEGIN");
    for (const region of DEMO_REGIONS) {
      await db.query(
        `INSERT INTO regions (code, label_fr, label_ar) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING`,
        [region.code, region.fr, region.ar],
      );
    }
    for (const city of DEMO_CITIES) {
      await db.query(
        `INSERT INTO cities (code, label_fr, label_ar, region_id, latitude, longitude)
         SELECT $1, $2, $3, r.id, $5, $6 FROM regions r WHERE r.code = $4
         ON CONFLICT (code) DO NOTHING`,
        [city.code, city.fr, city.ar, city.region, city.lat, city.lon],
      );
    }
    for (const family of DEMO_FAMILIES) {
      await db.query(
        `INSERT INTO occupations (code, label_fr, label_ar, kind) VALUES ($1, $2, $3, 'FAMILY')
         ON CONFLICT (code) DO NOTHING`,
        [family.code, family.fr, family.ar],
      );
    }
    for (const occupation of DEMO_OCCUPATIONS) {
      await db.query(
        `INSERT INTO occupations (code, label_fr, label_ar, kind, parent_id, parent_kind)
         SELECT $1, $2, $3, 'OCCUPATION', f.id, 'FAMILY' FROM occupations f WHERE f.code = $4
         ON CONFLICT (code) DO NOTHING`,
        [occupation.code, occupation.fr, occupation.ar, occupation.family],
      );
    }
    const skills = [...new Set(DEMO_PROFILES.flatMap((profile) => profile.skills))];
    for (const [index, skill] of skills.entries()) {
      await db.query(
        `INSERT INTO skills (code, label_fr, label_ar, status) VALUES ($1, $2, $3, 'APPROVED')
         ON CONFLICT (code) DO NOTHING`,
        [`DEMO_SKILL_${String(index + 1).padStart(2, "0")}`, skill, DEMO_SKILLS_AR[skill] ?? skill],
      );
    }
    await db.query("COMMIT");
    console.log(
      `Référentiels de démonstration prêts : ${String(DEMO_FAMILIES.length)} familles, ${String(DEMO_OCCUPATIONS.length)} métiers, ${String(DEMO_CITIES.length)} villes, ${String(skills.length)} compétences.`,
    );
    return 0;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.end();
  }
}

process.exitCode = await main();
