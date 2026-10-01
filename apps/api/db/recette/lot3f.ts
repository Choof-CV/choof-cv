// Données de RECETTE du Lot 3.F (offres, favoris, candidatures) : base de développement `choofcv_dev` UNIQUEMENT.
// Documentation : docs/database/recette-3f.md. Toutes les données sont SYNTHÉTIQUES (aucune donnée réelle ou
// personnelle) et identifiées par le préfixe de code `RECETTE_3F_`, le libellé « Recette 3F » et le domaine
// réservé `choofcv.test`.
//
//   node --env-file=<.env> db/recette/lot3f.ts seed --log <journal de l'API>   → crée les données de recette
//   node --env-file=<.env> db/recette/lot3f.ts status                          → état des données de recette
//   node --env-file=<.env> db/recette/lot3f.ts cleanup                         → supprime les données de recette
//
// `seed` passe par l'API démarrée (comptes, profil, CV PDF, CV vidéo : validations réelles des Lots 2, 3.B, 3.D,
// 3.E) ; les référentiels, l'entreprise et les offres sont insérés en SQL (aucune route de création n'existe avant
// le lot recruteur). Les mots de passe des comptes sont écrits hors du dépôt (~/.choofcv/recette/, mode 600).
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { loadApiConfig } from "../../src/config/app-config.ts";
import { jpeg, mp4 } from "../../test/media-fixtures.ts";

const USAGE =
  "Usage: node db/recette/lot3f.ts <seed --log <journal> [--api <url>] | status | cleanup>";
/** Seule base autorisée : la base de développement locale. */
const DEV_DATABASE = "choofcv_dev";
const PREFIX = "RECETTE_3F_";
const LABEL = "Recette 3F";
const COMPANY = "Entreprise fictive de recette 3F";
/** Code ISO 639-2 réservé à l'usage local (plage qaa–qtz) : aucune vraie langue. */
const LANGUAGE_CODE = "qaa";
const ACCOUNTS = {
  candidate: "candidat.recette3f@choofcv.test",
  recruiter: "recruteur.recette3f@choofcv.test",
} as const;
const CREDENTIALS_FILE = join(homedir(), ".choofcv", "recette", "lot3f-comptes.txt");
const DESCRIPTION =
  "Offre FICTIVE créée pour la recette du Lot 3.F de Choof CV. Aucune entreprise ni aucun poste réels.";

type Refs = Record<string, string>;

// Référentiels synthétiques : libellés explicitement « Recette 3F », jamais présentés comme officiels. Le libellé
// arabe (obligatoire en base) reprend le libellé français : aucune traduction n'est inventée (O-015).
const REGIONS = [
  ["REGION_NORD", "Région Nord (fictive)"],
  ["REGION_SUD", "Région Sud (fictive)"],
] as const;
const CITIES = [
  ["VILLE_A", "Ville A (fictive)", "REGION_NORD"],
  ["VILLE_B", "Ville B (fictive)", "REGION_NORD"],
  ["VILLE_C", "Ville C (fictive)", "REGION_SUD"],
] as const;
const CONTRACTS = [
  ["CONTRAT_CDI", "CDI (recette)"],
  ["CONTRAT_CDD", "CDD (recette)"],
  ["CONTRAT_STAGE", "Stage (recette)"],
] as const;
const FAMILIES = [
  ["FAMILLE_INFO", "Famille informatique (fictive)"],
  ["FAMILLE_COMMERCE", "Famille commerce et gestion (fictive)"],
] as const;
const OCCUPATIONS = [
  ["METIER_DEV", "Métier développement (fictif)", "FAMILLE_INFO"],
  ["METIER_SUPPORT", "Métier support informatique (fictif)", "FAMILLE_INFO"],
  ["METIER_VENTE", "Métier vente (fictif)", "FAMILLE_COMMERCE"],
  ["METIER_COMPTA", "Métier comptabilité (fictif)", "FAMILLE_COMMERCE"],
] as const;
const SKILLS = [
  ["COMPETENCE_JS", "Compétence JavaScript (recette)"],
  ["COMPETENCE_VENTE", "Compétence relation client (recette)"],
  ["COMPETENCE_TABLEUR", "Compétence tableur (recette)"],
] as const;

/** Modèles d'offres ; chacun décliné dans les 3 villes : 24 offres disponibles (pagination par 20). */
const TEMPLATES = [
  { title: "Développeur mobile", occupation: "METIER_DEV", skill: "COMPETENCE_JS" },
  { title: "Développeur web", occupation: "METIER_DEV", skill: "COMPETENCE_JS" },
  { title: "Technicien support", occupation: "METIER_SUPPORT", skill: null },
  { title: "Vendeur en magasin", occupation: "METIER_VENTE", skill: "COMPETENCE_VENTE" },
  { title: "Commercial terrain", occupation: "METIER_VENTE", skill: "COMPETENCE_VENTE" },
  { title: "Assistant comptable", occupation: "METIER_COMPTA", skill: "COMPETENCE_TABLEUR" },
  { title: "Comptable", occupation: "METIER_COMPTA", skill: "COMPETENCE_TABLEUR" },
  { title: "Stagiaire développement", occupation: "METIER_DEV", skill: null },
] as const;
const EXPERIENCE = [0, 1, 2, 3, 5, null] as const;

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  const option = (name: string) => {
    const index = rest.indexOf(`--${name}`);
    return index === -1 ? undefined : rest[index + 1];
  };
  const config = loadApiConfig();
  if (config.nodeEnv === "production" || config.database.database !== DEV_DATABASE) {
    console.error(`Refusé : données de recette autorisées uniquement dans ${DEV_DATABASE}.`);
    return 2;
  }
  const db = new pg.Client({ ...config.database, application_name: "choofcv-recette-3f" });
  await db.connect();
  try {
    switch (command) {
      case "seed": {
        const log = option("log");
        if (log === undefined) {
          console.error(USAGE);
          return 2;
        }
        await seed(db, option("api") ?? "http://127.0.0.1:3000", log);
        await status(db);
        return 0;
      }
      case "status":
        await status(db);
        return 0;
      case "cleanup":
        await cleanup(db);
        await status(db);
        return 0;
      default:
        console.error(USAGE);
        return 2;
    }
  } finally {
    await db.end();
  }
}

// Création.

async function seed(db: pg.Client, api: string, logFile: string): Promise<void> {
  const existing = await db.query(
    `SELECT 1 FROM companies WHERE name = $1
     UNION ALL SELECT 1 FROM users WHERE email = ANY($2)
     UNION ALL SELECT 1 FROM occupations WHERE code LIKE $3`,
    [COMPANY, Object.values(ACCOUNTS), `${PREFIX}%`],
  );
  if (existing.rowCount !== 0) {
    throw new Error(
      "données de recette déjà présentes : lancer d'abord « cleanup » pour les recréer",
    );
  }
  const health = await fetch(`${api}/health`).catch(() => null);
  if (health?.ok !== true) throw new Error(`API injoignable sur ${api} (démarrer l'API d'abord)`);

  // 1. Référentiels synthétiques, entreprise et offres (une transaction).
  const refs: Refs = {};
  await db.query("BEGIN");
  try {
    await insertReferentials(db, refs);
    refs["COMPANY"] = await insertId(db, "INSERT INTO companies (name) VALUES ($1) RETURNING id", [
      COMPANY,
    ]);
    await insertOffers(db, refs);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
  console.log("Référentiels, entreprise et offres de recette créés.");

  // 2. Comptes par l'API (inscription + code du pilote journal), mots de passe hors du dépôt.
  const passwords = {
    candidate: randomBytes(18).toString("base64url"),
    recruiter: randomBytes(18).toString("base64url"),
  };
  const candidate = await signUp(
    api,
    logFile,
    "CANDIDATE",
    ACCOUNTS.candidate,
    passwords.candidate,
  );
  const recruiter = await signUp(
    api,
    logFile,
    "RECRUITER",
    ACCOUNTS.recruiter,
    passwords.recruiter,
  );
  await db.query("INSERT INTO company_members (company_id, user_id) VALUES ($1, $2)", [
    refs["COMPANY"],
    recruiter.userId,
  ]);
  mkdirSync(join(homedir(), ".choofcv", "recette"), { recursive: true, mode: 0o700 });
  writeFileSync(
    CREDENTIALS_FILE,
    [
      "# Comptes de RECETTE du Lot 3.F (choofcv_dev uniquement, données synthétiques).",
      `candidat : ${ACCOUNTS.candidate}`,
      `mot de passe candidat : ${passwords.candidate}`,
      `recruteur : ${ACCOUNTS.recruiter}`,
      `mot de passe recruteur : ${passwords.recruiter}`,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  chmodSync(CREDENTIALS_FILE, 0o600);
  console.log(`Comptes de recette créés ; identifiants dans ${CREDENTIALS_FILE}.`);

  // 3. Prérequis de candidature, par les routes réelles : profil, CV PDF, CV vidéo publié.
  const call = (method: string, path: string, body?: unknown) =>
    request(api, method, path, candidate.token, body);
  await call("PUT", "/v1/candidate/profile", {
    firstName: "Candidat",
    lastName: "Recette 3F",
    headline: "Profil fictif de recette",
    cityId: refs["VILLE_A"],
    visibility: "ON_APPLICATION_ONLY",
  });
  const cv = new FormData();
  cv.append(
    "file",
    new Blob([new Uint8Array(recettePdf())], { type: "application/pdf" }),
    "CV fictif recette 3F.pdf",
  );
  await call("PUT", "/v1/candidate/profile/cv", cv);
  const media = new FormData();
  media.append("video", new Blob([new Uint8Array(mp4())], { type: "video/mp4" }), "recette-3f.mp4");
  media.append(
    "thumbnail",
    new Blob([new Uint8Array(jpeg(540, 960))], { type: "image/jpeg" }),
    "recette-3f.jpg",
  );
  const created = (await call("POST", "/v1/candidate/video-cvs", media)) as {
    videoCv: { id: string };
  };
  const videoId = created.videoCv.id;
  await waitForProcessing(call, videoId);
  await call("PUT", `/v1/candidate/video-cvs/${videoId}/metadata`, {
    title: "CV vidéo fictif de recette 3F",
    occupationId: refs["METIER_DEV"],
    skillIds: [refs["COMPETENCE_JS"]],
  });
  await call("POST", `/v1/candidate/video-cvs/${videoId}/publish`);
  console.log("Candidat de recette prêt : profil, CV PDF, CV vidéo publié.");

  // 4. Contrôle par l'API : fil paginé (20 + 4 offres disponibles).
  const page = (await call("GET", "/v1/candidate/jobs")) as {
    items: unknown[];
    nextCursor: string | null;
  };
  const next = (await call(
    "GET",
    `/v1/candidate/jobs?cursor=${encodeURIComponent(page.nextCursor ?? "")}`,
  )) as { items: unknown[]; nextCursor: string | null };
  console.log(
    `Contrôle API : page 1 = ${String(page.items.length)} offres, page 2 = ${String(next.items.length)} offres, ` +
      `fin = ${String(next.nextCursor === null)}.`,
  );
}

async function insertReferentials(db: pg.Client, refs: Refs): Promise<void> {
  const insert = async (
    table: string,
    key: string,
    label: string,
    extra: Record<string, unknown> = {},
  ) => {
    const columns = ["code", "label_fr", "label_ar", ...Object.keys(extra)];
    const values = [
      `${PREFIX}${key}`,
      `${LABEL} — ${label}`,
      `${LABEL} — ${label}`,
      ...Object.values(extra),
    ];
    refs[key] = await insertId(
      db,
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      values,
    );
  };
  for (const [key, label] of REGIONS) await insert("regions", key, label);
  for (const [key, label, region] of CITIES) {
    // Coordonnées obligatoires en base : point fictif (0, 0), jamais un lieu réel.
    await insert("cities", key, label, { region_id: refs[region], latitude: 0, longitude: 0 });
  }
  for (const [key, label] of CONTRACTS) await insert("contract_types", key, label);
  await insert("sectors", "SECTEUR", "Secteur fictif");
  for (const [key, label] of FAMILIES) await insert("occupations", key, label, { kind: "FAMILY" });
  for (const [key, label, family] of OCCUPATIONS) {
    await insert("occupations", key, label, {
      kind: "OCCUPATION",
      parent_id: refs[family],
      parent_kind: "FAMILY",
    });
  }
  for (const [key, label] of SKILLS) await insert("skills", key, label, { status: "APPROVED" });
  refs["LANGUE"] = await insertId(
    db,
    "INSERT INTO languages (code, label_fr, label_ar) VALUES ($1, $2, $2) RETURNING id",
    [LANGUAGE_CODE, `${LABEL} — Langue fictive`],
  );
}

async function insertOffers(db: pg.Client, refs: Refs): Promise<void> {
  const now = Date.now();
  const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000);
  const offer = async (values: {
    title: string;
    status?: string;
    occupation?: string | null;
    city?: string;
    contract?: string;
    experience?: number | null;
    remote?: boolean;
    mobility?: boolean;
    publishedHoursAgo?: number;
    closesAt?: Date | null;
    missions?: string | null;
  }) => {
    const status = values.status ?? "PUBLISHED";
    return insertId(
      db,
      `INSERT INTO job_offers (company_id, title, description, missions, occupation_id, sector_id, city_id,
         remote_possible, requires_mobility, contract_type_id, min_experience_years, status, published_at,
         closes_at, closed_at, archived_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
      [
        refs["COMPANY"],
        values.title,
        DESCRIPTION,
        values.missions ?? null,
        values.occupation === null || values.occupation === undefined
          ? null
          : refs[values.occupation],
        refs["SECTEUR"],
        values.city === undefined ? null : refs[values.city],
        values.remote ?? false,
        values.mobility ?? false,
        values.contract === undefined ? null : refs[values.contract],
        values.experience ?? null,
        status,
        status === "DRAFT" ? null : hoursAgo(values.publishedHoursAgo ?? 1),
        values.closesAt ?? null,
        status === "CLOSED" ? hoursAgo(0) : null,
        status === "ARCHIVED" ? hoursAgo(0) : null,
      ],
    );
  };

  // 24 offres disponibles : 8 métiers × 3 villes, contrats, expériences et télétravail variés.
  let index = 0;
  for (const template of TEMPLATES) {
    for (const [cityKey, cityLabel] of [
      ["VILLE_A", "A"],
      ["VILLE_B", "B"],
      ["VILLE_C", "C"],
    ] as const) {
      const contract =
        template.title === "Stagiaire développement"
          ? "CONTRAT_STAGE"
          : (["CONTRAT_CDI", "CONTRAT_CDD"] as const)[index % 2];
      const id = await offer({
        title: `${template.title} — Ville ${cityLabel} (recette 3F)`,
        occupation: template.occupation,
        city: cityKey,
        contract,
        experience: EXPERIENCE[index % EXPERIENCE.length] ?? null,
        remote: index % 4 === 0,
        mobility: template.title === "Commercial terrain",
        publishedHoursAgo: index + 1,
        // Une offre avec date limite future (affichage de la date limite).
        closesAt: index === 0 ? new Date(now + 30 * 24 * 3_600_000) : null,
        missions:
          index % 3 === 0 ? "Missions fictives de recette : accueil, suivi, compte rendu." : null,
      });
      if (template.skill !== null) {
        await db.query(
          "INSERT INTO job_offer_skills (job_offer_id, skill_id, is_required) VALUES ($1, $2, $3)",
          [id, refs[template.skill], index % 2 === 0],
        );
      }
      if (index % 5 === 0) {
        await db.query(
          `INSERT INTO job_offer_languages (job_offer_id, language_id, min_level, is_required)
           VALUES ($1, $2, 'INTERMEDIATE', false)`,
          [id, refs["LANGUE"]],
        );
      }
      index += 1;
    }
  }
  // Offres NON disponibles : jamais dans le fil ni la recherche.
  await offer({
    title: "Offre brouillon invisible (recette 3F)",
    status: "DRAFT",
    city: "VILLE_A",
  });
  await offer({
    title: "Offre en pause invisible (recette 3F)",
    status: "PAUSED",
    city: "VILLE_A",
  });
  await offer({
    title: "Offre clôturée invisible (recette 3F)",
    status: "CLOSED",
    city: "VILLE_B",
  });
  await offer({
    title: "Offre archivée invisible (recette 3F)",
    status: "ARCHIVED",
    city: "VILLE_C",
  });
  await offer({
    title: "Offre expirée invisible (recette 3F)",
    city: "VILLE_C",
    closesAt: hoursAgo(1),
  });
}

// État et suppression.

async function status(db: pg.Client): Promise<void> {
  const { rows } = await db.query<{ item: string; n: number }>(
    `SELECT 'référentiels RECETTE_3F_' AS item, (
       (SELECT count(*) FROM regions WHERE code LIKE $1) + (SELECT count(*) FROM cities WHERE code LIKE $1)
       + (SELECT count(*) FROM contract_types WHERE code LIKE $1) + (SELECT count(*) FROM sectors WHERE code LIKE $1)
       + (SELECT count(*) FROM occupations WHERE code LIKE $1) + (SELECT count(*) FROM skills WHERE code LIKE $1)
       + (SELECT count(*) FROM languages WHERE code = $4 AND label_fr LIKE $5))::int AS n
     UNION ALL SELECT 'entreprise de recette', count(*)::int FROM companies WHERE name = $2
     UNION ALL SELECT 'offres (toutes)', count(*)::int FROM job_offers j JOIN companies c ON c.id = j.company_id
       WHERE c.name = $2
     UNION ALL SELECT 'offres disponibles', count(*)::int FROM job_offers j JOIN companies c ON c.id = j.company_id
       WHERE c.name = $2 AND j.status = 'PUBLISHED' AND (j.closes_at IS NULL OR j.closes_at > now())
     UNION ALL SELECT 'comptes de recette', count(*)::int FROM users WHERE email = ANY($3)
     UNION ALL SELECT 'candidatures sur les offres de recette', count(*)::int FROM applications a
       JOIN job_offers j ON j.id = a.job_offer_id JOIN companies c ON c.id = j.company_id WHERE c.name = $2
     UNION ALL SELECT 'favoris sur les offres de recette', count(*)::int FROM candidate_job_favorites f
       JOIN job_offers j ON j.id = f.job_offer_id JOIN companies c ON c.id = j.company_id WHERE c.name = $2`,
    [`${PREFIX}%`, COMPANY, Object.values(ACCOUNTS), LANGUAGE_CODE, `${LABEL}%`],
  );
  for (const row of rows) console.log(`${row.item} : ${String(row.n)}`);
  console.log(
    `identifiants des comptes : ${existsSync(CREDENTIALS_FILE) ? CREDENTIALS_FILE : "absent"}`,
  );
}

/**
 * Supprime TOUTES les données de recette, en une transaction (tout ou rien). Les candidatures et favoris posés
 * sur les offres de recette par n'importe quel compte sont supprimés (ils n'ont de sens que pour la recette).
 * Les fichiers de stockage libérés passent dans la file `media_storage_deletions` (déclencheurs des Lots 3.D, 3.E,
 * 3.F) et sont supprimés par la purge de l'API. Si un compte non de recette utilise encore un référentiel de
 * recette (ville du profil, compétence…), la base refuse (ON DELETE RESTRICT) et rien n'est supprimé.
 */
async function cleanup(db: pg.Client): Promise<void> {
  await db.query("BEGIN");
  try {
    const users = (
      await db.query<{ id: string }>("SELECT id FROM users WHERE email = ANY($1)", [
        Object.values(ACCOUNTS),
      ])
    ).rows.map((row) => row.id);
    const offers = `SELECT j.id FROM job_offers j JOIN companies c ON c.id = j.company_id WHERE c.name = $1`;
    await db.query(`DELETE FROM applications WHERE job_offer_id IN (${offers})`, [COMPANY]);
    await db.query("DELETE FROM candidate_profiles WHERE user_id = ANY($1)", [users]);
    await db.query(`DELETE FROM job_offers WHERE id IN (${offers})`, [COMPANY]);
    await db.query("DELETE FROM companies WHERE name = $1", [COMPANY]);
    await db.query("DELETE FROM company_members WHERE user_id = ANY($1)", [users]);
    await db.query("DELETE FROM user_consents WHERE user_id = ANY($1)", [users]);
    await db.query("DELETE FROM users WHERE id = ANY($1)", [users]);
    await db.query("DELETE FROM skills WHERE code LIKE $1", [`${PREFIX}%`]);
    await db.query("DELETE FROM occupations WHERE code LIKE $1 AND kind = 'OCCUPATION'", [
      `${PREFIX}%`,
    ]);
    await db.query("DELETE FROM occupations WHERE code LIKE $1", [`${PREFIX}%`]);
    await db.query("DELETE FROM cities WHERE code LIKE $1", [`${PREFIX}%`]);
    for (const table of ["regions", "contract_types", "sectors"]) {
      await db.query(`DELETE FROM ${table} WHERE code LIKE $1`, [`${PREFIX}%`]);
    }
    await db.query("DELETE FROM languages WHERE code = $1 AND label_fr LIKE $2", [
      LANGUAGE_CODE,
      `${LABEL}%`,
    ]);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
  // Identifiants des comptes supprimés : le fichier n'a plus d'objet.
  rmSync(CREDENTIALS_FILE, { force: true });
  console.log(
    "Données de recette supprimées. Fichiers libérés : en file media_storage_deletions (purgés par l'API).",
  );
}

// Outils.

async function insertId(db: pg.Client, sql: string, values: unknown[]): Promise<string> {
  const { rows } = await db.query<{ id: string }>(sql, values);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("insertion sans identifiant");
  return id;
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
  let payload: string | FormData | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${api}${path}`, { method, headers, body: payload });
  const text = await response.text();
  if (!response.ok) {
    // Code d'erreur stable seulement : jamais le corps complet (aucune donnée sensible).
    const code = text === "" ? "" : ((JSON.parse(text) as { code?: string }).code ?? "");
    throw new Error(`${method} ${path} : ${String(response.status)} ${code}`);
  }
  return text === "" ? undefined : JSON.parse(text);
}

/** Inscription puis vérification avec le code écrit par le pilote journal de l'API (développement). */
async function signUp(
  api: string,
  logFile: string,
  role: "CANDIDATE" | "RECRUITER",
  identifier: string,
  password: string,
): Promise<{ token: string; userId: string }> {
  const start = existsSync(logFile) ? readFileSync(logFile).length : 0;
  await request(api, "POST", "/v1/auth/register", undefined, {
    role,
    identifier,
    password,
    consents: { terms: true, privacy: true, dataProcessing: true },
  });
  const [local = "", domain = ""] = identifier.split("@");
  const masked = `${local.slice(0, 1)}***@${domain}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`code de vérification (\\d{6}) pour ${masked}`, "g");
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const matches = [...readFileSync(logFile).subarray(start).toString("utf8").matchAll(pattern)];
    const code = matches.at(-1)?.[1];
    if (code !== undefined) {
      const verified = (await request(api, "POST", "/v1/auth/verify", undefined, {
        identifier,
        code,
      })) as {
        session: { token: string };
        user: { id: string };
      };
      return { token: verified.session.token, userId: verified.user.id };
    }
    // Le journal de l'API est écrit par blocs : quelques requêtes le font avancer.
    await fetch(`${api}/health`).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`code de vérification introuvable dans ${logFile}`);
}

async function waitForProcessing(
  call: (method: string, path: string) => Promise<unknown>,
  videoId: string,
): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const { videoCv } = (await call("GET", `/v1/candidate/video-cvs/${videoId}`)) as {
      videoCv: { status: string };
    };
    if (videoCv.status === "DRAFT") return;
    if (videoCv.status !== "PROCESSING")
      throw new Error(`CV vidéo de recette : statut ${videoCv.status}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("CV vidéo de recette : traitement trop long");
}

/** CV PDF d'une page, texte fictif (aucune donnée personnelle), structure PDF 1.4 valide. */
function recettePdf(): Buffer {
  const text = "CV FICTIF - recette du Lot 3.F de Choof CV - aucune donnee reelle";
  const stream = `BT /F1 14 Tf 50 780 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body +=
    `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n` +
    offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Message seul : ni pile, ni configuration de connexion, ni mot de passe.
  console.error(`Recette 3F : échec — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
