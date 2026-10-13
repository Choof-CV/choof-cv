// Masquage des données sensibles avant tout signalement d'erreur (D-026 : aucune donnée personnelle dans les
// journaux). Volontairement prudent : mieux vaut masquer un nombre inoffensif qu'envoyer un code ou un jeton.

export const REDACTED = "[REDACTED]";

const MAX_DEPTH = 5;
const MAX_ITEMS = 20;
const MAX_STRING = 2000;

// Clés toujours masquées (comparées sans casse, ni `_`, ni `-`) : secrets, codes, contenus et identités.
const SENSITIVE_KEYS = new Set([
  "code",
  "verificationcode",
  "resetcode",
  "otp",
  "pin",
  "pwd",
  "passphrase",
  "key",
  "storagekey",
  "videokey",
  "thumbnailkey",
  "url",
  "uri",
  "href",
  "body",
  "headers",
  "email",
  "phone",
  "identifier",
  "destination",
  "firstname",
  "lastname",
  "fullname",
  "birthdate",
  "address",
  "ip",
]);
// Fragments de clé masqués où qu'ils apparaissent (`newPassword`, `sessionToken`, `x-api-key`, …).
const SENSITIVE_FRAGMENTS = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "apikey",
  "signature",
  "credential",
  "url",
  "uri",
  "href",
];

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, "");
}

/** Clé dont la valeur n'est jamais transmise. */
export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  return (
    SENSITIVE_KEYS.has(normalized) ||
    SENSITIVE_FRAGMENTS.some((fragment) => normalized.includes(fragment))
  );
}

const PATTERNS: readonly [RegExp, string | ((match: string) => string)][] = [
  // En-tête d'autorisation recopié dans un message.
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`],
  // Toute URL est privée par défaut : masquer aussi les chemins et les identifiants, même sans signature.
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, REDACTED],
  // Couple clé=valeur sensible dans un texte (`password=…`, `token: …`).
  [
    /\b([A-Za-z_-]*(?:password|passwd|secret|token|code|otp|apikey|api_key|signature)[A-Za-z_-]*)("?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi,
    `$1$2${REDACTED}`,
  ],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]"],
  // Jeton opaque (session, réinitialisation) ; un UUID n'est pas un secret et reste lisible.
  [
    /(?<![\w-])(?![0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\w-]))[A-Za-z0-9_-]{32,}(?![\w-])/gi,
    REDACTED,
  ],
  // Numéro de téléphone (chiffres séparés par des espaces ou des points, jamais par `-` ni `:`).
  [/(?<![\w.:-])\+?\d(?:[ .]?\d){8,14}(?![\w.:-])/g, "[PHONE]"],
  // Code de vérification à 6 chiffres.
  [/(?<![\w.:-])\d{6}(?![\w.:-])/g, "[CODE]"],
];

/** Texte libre (message, pile) : jetons, liens, adresses, numéros et codes masqués ; longueur bornée. */
export function redactText(text: string): string {
  let result = text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}…` : text;
  for (const [pattern, replacement] of PATTERNS) {
    result =
      typeof replacement === "string"
        ? result.replace(pattern, replacement)
        : result.replace(pattern, replacement);
  }
  return result;
}

/** Valeur quelconque : clés sensibles masquées, textes nettoyés, profondeur et taille bornées. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") {
    return typeof value === "function" || typeof value === "symbol" ? undefined : value;
  }
  if (depth >= MAX_DEPTH) return REDACTED;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ITEMS).map((item) => redact(item, depth + 1));
  }
  if (value instanceof Date) return value.toISOString();
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .slice(0, MAX_ITEMS)
      .map(([key, item]) => [key, isSensitiveKey(key) ? REDACTED : redact(item, depth + 1)]),
  );
}
