// Démonstration des Speed Meetings EN DIRECT (bouton « ● 3 en direct » du fil, CDC §9.4) : base de
// développement `choofcv_dev` UNIQUEMENT. Une entreprise de démonstration vérifiée ouvre un Speed Meeting en
// direct par famille de métiers (les premières actives, ou `--count`), à distance, accès public, pendant deux
// heures : un candidat ne voit dans le compteur que ceux de son domaine (métier de son CV vidéo publié).
//
//   node --env-file=<.env> db/recette/demo-live.ts seed [--count 5] [--api <url>]  → ouvre les directs
//   node --env-file=<.env> db/recette/demo-live.ts status                           → directs en cours
//   node --env-file=<.env> db/recette/demo-live.ts close [--api <url>]              → les clôture
//   node --env-file=<.env> db/recette/demo-live.ts account [--api <url>]            → nouveau mot de passe du recruteur
//
// Compte recruteur : demo-live-recruteur@choofcv.test (mot de passe renouvelé à chaque commande, jamais affiché :
// écrit dans ~/.choofcv/recette/demo-live-recruteur.txt, mode 600).
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { hashPassword } from "../../src/auth/credentials.ts";
import { loadApiConfig } from "../../src/config/app-config.ts";

const DEV_DATABASE = "choofcv_dev";
const RECRUITER_EMAIL = "demo-live-recruteur@choofcv.test";
const TITLE_PREFIX = "Speed Meeting démo — ";
/** Identifiants du compte recruteur de démonstration : hors du dépôt, lisibles par l'utilisateur seul. */
const CREDENTIALS_FILE = join(homedir(), ".choofcv", "recette", "demo-live-recruteur.txt");
const USAGE =
  "Usage: node db/recette/demo-live.ts <seed [--count <n>] [--api <url>] | status | close | account>";

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  const option = (name: string) => {
    const index = rest.indexOf(`--${name}`);
    return index === -1 ? undefined : rest[index + 1];
  };
  const config = loadApiConfig();
  if (config.nodeEnv === "production" || config.database.database !== DEV_DATABASE) {
    console.error(`Refusé : démonstration autorisée uniquement dans ${DEV_DATABASE}.`);
    return 2;
  }
  const api = option("api") ?? "http://127.0.0.1:3000";
  const db = new pg.Client({ ...config.database, application_name: "choofcv-demo-live" });
  await db.connect();
  try {
    if (command === "status") {
      await printStatus(db);
      return 0;
    }
    if (command === "account") {
      await signInRecruiter(db, api, true);
      console.log(`Identifiants du recruteur de démonstration : ${CREDENTIALS_FILE}`);
      return 0;
    }
    if (command !== "seed" && command !== "close") {
      console.error(USAGE);
      return 2;
    }
    const call = await signInRecruiter(db, api);
    if (command === "close") {
      const { rows } = await db.query<{ id: string }>(
        `SELECT m.id FROM speed_meetings m JOIN company_members cm ON cm.company_id = m.company_id
         JOIN users u ON u.id = cm.user_id WHERE u.email = $1 AND m.status = 'LIVE'`,
        [RECRUITER_EMAIL],
      );
      for (const row of rows) await call("POST", `/v1/recruiter/speed-meetings/${row.id}/close`);
      console.log(`${String(rows.length)} direct(s) de démonstration clôturé(s).`);
      return 0;
    }
    const count = Math.min(10, Math.max(1, Number(option("count") ?? "5")));
    const { cityId } = await ensureCompany(db, call);
    const families = (
      await db.query<{ id: string; label_fr: string }>(
        `SELECT id, label_fr FROM occupations WHERE is_active AND kind = 'FAMILY'
         ORDER BY (code LIKE 'RECETTE_%'), label_fr LIMIT $1`,
        [count],
      )
    ).rows;
    if (families.length === 0) throw new Error("aucune famille de métiers active (Référentiels)");
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    for (const family of families) {
      const created = (await call("POST", "/v1/recruiter/speed-meetings", {
        title: `${TITLE_PREFIX}${family.label_fr}`,
        description: "Speed Meeting de démonstration : entretiens vidéo de 10 minutes.",
        cityId,
        mode: "REMOTE",
        visioUrl: "https://meet.example.com/choofcv-demo",
        access: "PUBLIC",
        urgent: false,
        date: tomorrow,
        startTime: "10:00",
        endTime: "12:00",
        interviewMinutes: 10,
        places: 12,
        criteria: {
          occupationId: family.id,
          regionId: null,
          minExperienceYears: null,
          skillIds: [],
          availableByEvent: false,
        },
      })) as { speedMeeting: { id: string } };
      const id = created.speedMeeting.id;
      await call("POST", `/v1/recruiter/speed-meetings/${id}/publish`);
      // Démarrage dans 5 minutes pour deux heures (même méthode que les tests), puis ouverture : EN DIRECT.
      await db.query(
        `UPDATE speed_meetings SET starts_at = now() + interval '5 minutes',
           ends_at = now() + interval '125 minutes' WHERE id = $1`,
        [id],
      );
      await call("POST", `/v1/recruiter/speed-meetings/${id}/open`);
      console.log(`en direct : ${TITLE_PREFIX}${family.label_fr}`);
    }
    await printStatus(db);
    return 0;
  } finally {
    await db.end();
  }
}

/**
 * Compte recruteur de démonstration (créé au besoin) et session ouverte. Le mot de passe déjà remis (fichier
 * d'identifiants) est conservé tant qu'il fonctionne, pour ne pas déconnecter la démonstration en cours ; sinon
 * il est renouvelé (commande `account` : toujours renouvelé).
 */
async function signInRecruiter(db: pg.Client, api: string, renew = false): Promise<Call> {
  const previous = renew ? undefined : storedPassword();
  if (previous !== undefined) {
    try {
      const session = (await request(api, "POST", "/v1/auth/login", undefined, {
        identifier: RECRUITER_EMAIL,
        password: previous,
      })) as { session: { token: string } };
      const token = session.session.token;
      return (method, path, body) => request(api, method, path, token, body);
    } catch {
      // Mot de passe périmé ou compte absent : renouvelé ci-dessous.
    }
  }
  const password = randomBytes(18).toString("base64url");
  const hash = await hashPassword(password);
  await db.query(
    `INSERT INTO users (role, email, password_hash, status, verified_at)
     VALUES ('RECRUITER', $1, $2, 'ACTIVE', now())
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
    [RECRUITER_EMAIL, hash],
  );
  const session = (await request(api, "POST", "/v1/auth/login", undefined, {
    identifier: RECRUITER_EMAIL,
    password,
  })) as { session: { token: string } };
  const token = session.session.token;
  mkdirSync(join(homedir(), ".choofcv", "recette"), { recursive: true, mode: 0o700 });
  writeFileSync(
    CREDENTIALS_FILE,
    `# Recruteur de DÉMONSTRATION (choofcv_dev uniquement).
${RECRUITER_EMAIL} : ${password}
`,
    { mode: 0o600 },
  );
  chmodSync(CREDENTIALS_FILE, 0o600);
  return (method, path, body) => request(api, method, path, token, body);
}

/** Mot de passe du fichier d'identifiants (ligne « adresse : mot de passe »), s'il existe. */
function storedPassword(): string | undefined {
  try {
    const line = readFileSync(CREDENTIALS_FILE, "utf8")
      .split(/\r?\n/)
      .find((entry) => entry.startsWith(`${RECRUITER_EMAIL} : `));
    return line?.slice(RECRUITER_EMAIL.length + 3).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Entreprise de démonstration vérifiée (créée au besoin) ; ville et secteur : les premiers actifs. */
async function ensureCompany(
  db: pg.Client,
  call: Call,
): Promise<{ cityId: string; sectorId: string }> {
  const first = async (table: string) =>
    (
      await db.query<{ id: string }>(
        `SELECT id FROM ${table} WHERE is_active ORDER BY (code LIKE 'RECETTE_%'), code LIMIT 1`,
      )
    ).rows[0]?.id;
  const cityId = await first("cities");
  const sectorId = await first("sectors");
  if (cityId === undefined || sectorId === undefined)
    throw new Error("référentiels insuffisants (ville et secteur actifs)");
  const existing = await db.query<{ company_id: string }>(
    `SELECT cm.company_id FROM company_members cm JOIN users u ON u.id = cm.user_id WHERE u.email = $1`,
    [RECRUITER_EMAIL],
  );
  let companyId = existing.rows[0]?.company_id;
  if (companyId === undefined) {
    const created = (await call("POST", "/v1/recruiter/company", {
      name: "Entreprise de démonstration Choof CV",
      sectorId,
      cityId,
      description: "Entreprise fictive pour la démonstration des Speed Meetings en direct.",
      representative: {
        firstName: "Démo",
        lastName: "Recrutement",
        jobTitle: "Responsable du recrutement",
        professionalEmail: "demo-live.pro@choofcv.test",
        professionalPhone: "0600000000",
      },
    })) as { company: { id: string } };
    companyId = created.company.id;
  }
  await db.query(
    "UPDATE companies SET verification_status = 'VERIFIED', verified_at = coalesce(verified_at, now()) WHERE id = $1",
    [companyId],
  );
  return { cityId, sectorId };
}

async function printStatus(db: pg.Client): Promise<void> {
  const { rows } = await db.query<{ title: string; ends: string }>(
    `SELECT m.title, to_char(m.ends_at, 'HH24:MI') AS ends FROM speed_meetings m
     JOIN company_members cm ON cm.company_id = m.company_id JOIN users u ON u.id = cm.user_id
     WHERE u.email = $1 AND m.status = 'LIVE' ORDER BY m.title`,
    [RECRUITER_EMAIL],
  );
  console.log(`${String(rows.length)} Speed Meeting(s) de démonstration en direct :`);
  for (const row of rows) console.log(`  - ${row.title} (jusqu'à ${row.ends})`);
}

async function request(
  api: string,
  method: string,
  path: string,
  token: string | undefined,
  body?: unknown,
): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token !== undefined) headers["Authorization"] = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${api}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    // Code d'erreur et motifs de validation seulement : jamais le corps complet.
    const problem =
      text === ""
        ? {}
        : (JSON.parse(text) as { code?: string; errors?: { path: string; code: string }[] });
    const detail = problem.errors?.map((issue) => `${issue.path}: ${issue.code}`).join(", ") ?? "";
    throw new Error(
      `${method} ${path} : ${String(response.status)} ${problem.code ?? ""} ${detail}`.trim(),
    );
  }
  return text === "" ? undefined : JSON.parse(text);
}

process.exitCode = await main(process.argv.slice(2));
