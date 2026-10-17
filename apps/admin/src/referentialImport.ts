import type { ReferentialImportRow, ReferentialType } from "./contracts.ts";

/**
 * Import d'un référentiel depuis un fichier rempli par Choof CV (demande du 17/10/2026) : modèle téléchargeable, puis
 * fichier « CSV UTF-8 » enregistré depuis Excel (séparateur « ; » ou « , »). Colonnes en français ; synonymes séparés
 * par « | ». Le contrôle des valeurs reste celui de l'API (vérification seule avant tout import).
 */
type Column = {
  header: string;
  key: keyof ReferentialImportRow;
  kind: "text" | "int" | "bool" | "number" | "list";
};

const COMMON: Column[] = [
  { header: "code", key: "code", kind: "text" },
  { header: "libelle_fr", key: "labelFr", kind: "text" },
  { header: "libelle_ar", key: "labelAr", kind: "text" },
  { header: "ordre", key: "sortOrder", kind: "int" },
  { header: "actif", key: "isActive", kind: "bool" },
];
const SYNONYMS: Column[] = [
  { header: "synonymes_fr", key: "synonymsFr", kind: "list" },
  { header: "synonymes_ar", key: "synonymsAr", kind: "list" },
];

export function importColumns(type: ReferentialType): Column[] {
  if (type === "cities")
    return [
      ...COMMON,
      { header: "code_region", key: "regionCode", kind: "text" },
      { header: "latitude", key: "latitude", kind: "number" },
      { header: "longitude", key: "longitude", kind: "number" },
    ];
  if (type === "occupations")
    return [...COMMON, { header: "code_famille", key: "parentCode", kind: "text" }, ...SYNONYMS];
  if (type === "skills")
    return [...COMMON, ...SYNONYMS, { header: "etat", key: "status", kind: "text" }];
  return COMMON;
}

/** Exemples du modèle (libellés arabes à remplacer par les libellés approuvés par Choof CV). */
const EXAMPLES: Partial<Record<ReferentialType, string[][]>> = {
  regions: [["R_CASA_SETTAT", "Casablanca-Settat", "الدار البيضاء-سطات", "1", "oui"]],
  cities: [
    [
      "CASABLANCA",
      "Casablanca",
      "الدار البيضاء",
      "1",
      "oui",
      "R_CASA_SETTAT",
      "33,5731",
      "-7,5898",
    ],
  ],
  occupations: [
    ["F_COMMERCE", "Commerce et vente", "التجارة والبيع", "1", "oui", "", "", ""],
    [
      "COMMERCIAL_TERRAIN",
      "Commercial terrain",
      "مندوب مبيعات ميداني",
      "1",
      "oui",
      "F_COMMERCE",
      "Commercial|Délégué commercial",
      "",
    ],
  ],
  skills: [["NEGOCIATION", "Négociation", "التفاوض", "1", "oui", "Négocier", "", "APPROVED"]],
  // Langues : code ISO 639 en minuscules (règle de la base).
  languages: [["fr", "Français", "الفرنسية", "1", "oui"]],
};

/** Marque d'ordre des octets UTF-8 : Excel lit alors accents et arabe correctement. */
const BOM = String.fromCharCode(0xfeff);

const quote = (value: string) =>
  /[";\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** Modèle à ouvrir dans Excel : BOM UTF-8 (accents et arabe lisibles), séparateur « ; ». */
export function templateCsv(type: ReferentialType): string {
  const columns = importColumns(type);
  const example = EXAMPLES[type] ?? [
    ["CODE_EXEMPLE", "Libellé français", "التسمية بالعربية", "1", "oui"],
  ];
  const lines = [columns.map((column) => column.header), ...example];
  return `${BOM}${lines.map((line) => line.map(quote).join(";")).join("\r\n")}\r\n`;
}

/** Lecture CSV : guillemets (« "" » échappé), retours à la ligne dans un champ, CRLF ; séparateur du titre. */
export function parseCsv(text: string): string[][] {
  const source = text.startsWith(BOM) ? text.slice(1) : text;
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const separator = [";", ",", "\t"].reduce((best, candidate) =>
    firstLine.split(candidate).length > firstLine.split(best).length ? candidate : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === separator) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((line) => line.some((cell) => cell.trim() !== ""));
}

const normalize = (header: string) =>
  header
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\s-]+/g, "_");

export interface ParsedImport {
  rows: ReferentialImportRow[];
  /** Problèmes de lecture du fichier (ligne : numéro dans Excel, titre = ligne 1). */
  problems: { line: number; message: string }[];
}

/** Fichier → lignes d'import ; cellule vide = valeur absente (valeur existante conservée). */
export function rowsFromCsv(type: ReferentialType, text: string): ParsedImport {
  const [header, ...lines] = parseCsv(text);
  const problems: ParsedImport["problems"] = [];
  if (header === undefined) return { rows: [], problems: [{ line: 1, message: "Fichier vide." }] };
  const columns = importColumns(type);
  const positions = header.map((name) =>
    columns.find((column) => column.header === normalize(name)),
  );
  header.forEach((name, index) => {
    if (positions[index] === undefined && name.trim() !== "")
      problems.push({
        line: 1,
        message: `Colonne inconnue pour ce référentiel : « ${name.trim()} ».`,
      });
  });
  for (const required of ["code", "libelle_fr", "libelle_ar"])
    if (!positions.some((column) => column?.header === required))
      problems.push({ line: 1, message: `Colonne obligatoire absente : « ${required} ».` });
  const rows = lines.map((cells, lineIndex) => {
    const line = lineIndex + 2;
    const row: Record<string, unknown> = {};
    cells.forEach((raw, index) => {
      const column = positions[index];
      const value = raw.trim();
      if (column === undefined || value === "") return;
      if (column.kind === "text") row[column.key] = value;
      else if (column.kind === "list")
        row[column.key] = value
          .split("|")
          .map((item) => item.trim())
          .filter(Boolean);
      else if (column.kind === "bool") {
        const yes = ["oui", "true", "1", "vrai", "actif"].includes(value.toLowerCase());
        const no = ["non", "false", "0", "faux", "inactif"].includes(value.toLowerCase());
        if (yes || no) row[column.key] = yes;
        else problems.push({ line, message: `« ${column.header} » : oui ou non attendu.` });
      } else {
        const number = Number(value.replace(",", "."));
        if (Number.isNaN(number) || (column.kind === "int" && !Number.isInteger(number)))
          problems.push({ line, message: `« ${column.header} » : nombre attendu.` });
        else row[column.key] = number;
      }
    });
    return row as ReferentialImportRow;
  });
  if (rows.length === 0) problems.push({ line: 2, message: "Aucune ligne de données." });
  return { rows, problems };
}

/** Motifs de l'API, en clair. */
const REASONS: Record<string, string> = {
  unknown: "code inconnu",
  required: "valeur obligatoire pour une création",
  locked: "la famille d'un métier existant ne change pas",
  not_a_family: "le code désigne un métier, pas une famille",
  duplicate: "code en double dans le fichier",
  not_allowed: "colonne non prévue pour ce référentiel",
  invalid: "valeur refusée (format du code, coordonnées…)",
  already_exists: "code déjà utilisé",
  unknown_reference: "référence inconnue",
};
const FIELDS: Record<string, string> = Object.fromEntries(
  [
    ...COMMON,
    ...SYNONYMS,
    { header: "code_region", key: "regionCode" },
    { header: "latitude", key: "latitude" },
    { header: "longitude", key: "longitude" },
    { header: "code_famille", key: "parentCode" },
    { header: "etat", key: "status" },
  ].map((column) => [column.key, column.header]),
);

/** Erreur de l'API sur la ligne `row` (rang dans `rows`) → message avec le numéro de ligne d'Excel. */
export function describeImportError(error: { row: number; path: string; code: string }): string {
  return `Ligne ${String(error.row + 2)} · ${FIELDS[error.path] ?? error.path} : ${REASONS[error.code] ?? error.code}`;
}
