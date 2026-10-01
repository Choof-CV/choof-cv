import { z } from "zod";

/**
 * Pagination par curseur (listes du Lot 3.F) : tri décroissant sur (date, identifiant), unique et stable.
 * Contrairement à un décalage (`offset`), une offre publiée pendant la lecture ne décale pas les pages : ni
 * doublon, ni élément sauté. Le curseur est opaque pour le client (base64url).
 */
export interface Cursor {
  /** Horodatage exact (microsecondes, UTC) de la dernière ligne de la page précédente. */
  at: string;
  id: string;
}

/** Horodatage produit par `CURSOR_AT` (précision de PostgreSQL : microseconde). */
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const cursorSchema = z.strictObject({ at: z.string().regex(AT), id: z.uuid() });

/** Expression SQL de l'horodatage d'un curseur : exact, indépendant du fuseau de la session. */
export const CURSOR_AT = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify({ at: cursor.at, id: cursor.id }), "utf8").toString(
    "base64url",
  );
}

export function decodeCursor(raw: string): Cursor | null {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(raw)) return null;
  try {
    const parsed = cursorSchema.safeParse(
      JSON.parse(Buffer.from(raw, "base64url").toString("utf8")),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Taille de page : 20 par défaut, 50 au plus. */
export const PAGE_DEFAULT = 20;
export const PAGE_MAX = 50;

/** Paramètres de pagination (chaîne de requête) ; curseur illisible → 400 `invalid_cursor`. */
export const pageQuery = {
  cursor: z
    .string()
    .transform((value, context) => {
      const cursor = decodeCursor(value);
      if (cursor === null) {
        context.addIssue({ code: "custom", message: "invalid_cursor" });
        return z.NEVER;
      }
      return cursor;
    })
    .optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_MAX).default(PAGE_DEFAULT),
};

/**
 * Page de résultats : la requête lit `limit + 1` lignes ; la ligne en trop indique une page suivante, dont
 * le curseur est celui de la dernière ligne rendue.
 */
export function toPage<Row extends { cursor_at: string; cursor_id: string }, Item>(
  rows: Row[],
  limit: number,
  view: (row: Row) => Item,
): { items: Item[]; nextCursor: string | null } {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(view),
    nextCursor:
      rows.length > limit && last !== undefined
        ? encodeCursor({ at: last.cursor_at, id: last.cursor_id })
        : null,
  };
}

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });
