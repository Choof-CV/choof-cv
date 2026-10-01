// Outils purs sur les catalogues (sans React Native) : contrôles de complétude, testés par `node --test`.

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]> };

/** Catalogue ou traduction partielle : une clé absente (`undefined`) n'est pas une clé traduite. */
type Tree = { readonly [key: string]: string | Tree | undefined };

/** Clés feuilles d'un catalogue, en notation pointée (`settings.api.title`). */
export function flattenKeys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    if (value === undefined) {
      return [];
    }
    return typeof value === "string" ? [path] : flattenKeys(value, path);
  });
}

/** Clés du catalogue de référence absentes d'une traduction (affichées dans la langue de repli). */
export function missingKeys(reference: Tree, translation: Tree): string[] {
  const present = new Set(flattenKeys(translation));
  return flattenKeys(reference).filter((key) => !present.has(key));
}

/** Clés d'une traduction inconnues du catalogue de référence (fautes de frappe, clés obsolètes). */
export function unknownKeys(reference: Tree, translation: Tree): string[] {
  const known = new Set(flattenKeys(reference));
  return flattenKeys(translation).filter((key) => !known.has(key));
}

/** Clés dont la valeur est vide ou blanche. */
export function blankValues(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    if (value === undefined) {
      return [];
    }
    if (typeof value === "string") {
      return value.trim() === "" ? [path] : [];
    }
    return blankValues(value, path);
  });
}
