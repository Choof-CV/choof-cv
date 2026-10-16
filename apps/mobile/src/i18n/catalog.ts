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

/** Catalogue complet avec les mêmes clés, mais des valeurs traduites libres. */
export type Translation<T> = { [K in keyof T]: T[K] extends string ? string : Translation<T[K]> };

export function flattenValues(tree: Tree, prefix = ""): Record<string, string> {
  return Object.fromEntries(
    Object.entries(tree).flatMap(([key, value]) => {
      const path = prefix === "" ? key : prefix + "." + key;
      if (value === undefined) return [];
      return typeof value === "string"
        ? [[path, value]]
        : Object.entries(flattenValues(value, path));
    }),
  );
}

/** Compare aussi les répétitions : un placeholder ajouté ou retiré est une erreur. */
export function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map((match) => match[1] ?? "").sort();
}

/** Contrôle du catalogue MVP : aucune traduction utilisateur ne peut compter sur le fallback. */
export function translationIssues(
  reference: Tree,
  translation: Tree,
  identicalAllowed: readonly string[] = [],
): string[] {
  const source = flattenValues(reference);
  const translated = flattenValues(translation);
  const allowed = new Set(identicalAllowed);
  const issues = [
    ...missingKeys(reference, translation).map((key) => key + ":missing"),
    ...unknownKeys(reference, translation).map((key) => key + ":unknown"),
    ...blankValues(translation).map((key) => key + ":blank"),
  ];
  for (const [key, value] of Object.entries(source)) {
    const target = translated[key];
    if (target === undefined) continue;
    if (JSON.stringify(placeholders(value)) !== JSON.stringify(placeholders(target)))
      issues.push(key + ":placeholders");
    if (value === target && !allowed.has(key)) issues.push(key + ":identical");
    // Les gabarits composés uniquement de variables, chiffres et ponctuation n'ont pas de texte à traduire.
    const prose = target.replace(/\{\{[^}]*\}\}/g, "");
    if (/\p{L}/u.test(prose) && !/\p{Script=Arabic}/u.test(prose) && !allowed.has(key))
      issues.push(key + ":not_arabic");
  }
  return issues;
}
