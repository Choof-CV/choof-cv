// Comptes d'administration (Lot 3.K, CDC §10, §11) : création en ligne de commande SEULEMENT, jamais par l'API ni
// par l'inscription publique (choix de l'utilisateur du 04/10/2026).
//   node db/staff.ts create --role ADMIN|MODERATOR --email <adresse> --password-file <fichier>
//   node db/staff.ts list
// Connexion : mêmes variables que l'API (DATABASE_HOST, _PORT, _NAME, _USER, DATABASE_PASSWORD_FILE). Le mot de
// passe du compte est lu dans un fichier (jamais en argument, jamais affiché) ; 12 caractères au moins.
import { readFileSync } from "node:fs";
import pg from "pg";
import { hashPassword } from "../src/auth/credentials.ts";
import { loadApiConfig } from "../src/config/app-config.ts";

const USAGE = [
  "Usage :",
  "  node db/staff.ts create --role ADMIN|MODERATOR --email <adresse> --password-file <fichier>",
  "  node db/staff.ts list",
].join("\n");
const STAFF_ROLES = ["ADMIN", "MODERATOR"] as const;
type StaffRole = (typeof STAFF_ROLES)[number];
export const STAFF_PASSWORD_MIN_LENGTH = 12;

/** Arguments de `create` : rôle, adresse (en minuscules) et fichier du mot de passe ; `null` si invalides. */
export function parseCreate(
  args: string[],
): { role: StaffRole; email: string; passwordFile: string } | null {
  const options = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (key === undefined || value === undefined || !key.startsWith("--") || options.has(key))
      return null;
    options.set(key, value);
  }
  const role = options.get("--role");
  const email = options.get("--email")?.trim().toLowerCase();
  const passwordFile = options.get("--password-file");
  if (options.size !== 3 || role === undefined || email === undefined || passwordFile === undefined)
    return null;
  if (!(STAFF_ROLES as readonly string[]).includes(role)) return null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return null;
  return { role: role as StaffRole, email, passwordFile };
}

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  const { database } = loadApiConfig();
  const client = new pg.Client({ ...database, application_name: "choofcv-staff" });
  if (command === "list" && rest.length === 0) {
    await client.connect();
    try {
      const { rows } = await client.query<{ role: string; email: string | null; status: string }>(
        "SELECT role, email, status FROM users WHERE role IN ('ADMIN', 'MODERATOR') ORDER BY created_at",
      );
      for (const row of rows) console.log(`${row.role}\t${row.email ?? "-"}\t${row.status}`);
      if (rows.length === 0) console.log("Aucun compte d'administration.");
      return 0;
    } finally {
      await client.end();
    }
  }
  const input = command === "create" ? parseCreate(rest) : null;
  if (input === null) {
    console.error(USAGE);
    return 2;
  }
  const password = readFileSync(input.passwordFile, "utf8").replace(/\r?\n$/, "");
  if ([...password].length < STAFF_PASSWORD_MIN_LENGTH || [...password].length > 128) {
    console.error(`Mot de passe refusé : ${String(STAFF_PASSWORD_MIN_LENGTH)} à 128 caractères.`);
    return 2;
  }
  const passwordHash = await hashPassword(password);
  await client.connect();
  try {
    const { rowCount } = await client.query(
      `INSERT INTO users (role, email, password_hash, status, verified_at) VALUES ($1, $2, $3, 'ACTIVE', now())
       ON CONFLICT DO NOTHING`,
      [input.role, input.email, passwordHash],
    );
    if (rowCount !== 1) {
      console.error("Création refusée : cette adresse est déjà utilisée par un compte.");
      return 1;
    }
    console.log(`Compte ${input.role} créé : ${input.email}`);
    return 0;
  } finally {
    await client.end();
  }
}

if (process.argv[1]?.endsWith("staff.ts") === true) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    // Message seul : ni pile, ni configuration de connexion, ni mot de passe.
    console.error(`Commande échouée : ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
