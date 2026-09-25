// @ts-check

/**
 * @typedef {{ name: string, versions: string[], license: string, platformSpecific?: boolean }} LicensedPackage
 * @typedef {{ license: string, packages: string[], decision: string, reason: string }} PackageLicenseException
 * @typedef {{ decision: string, reason: string, packages: string[] }} ToolingRoots
 * @typedef {{ allowed: string[], allowedForDevTooling: string[], allowedForPackages?: PackageLicenseException[], toolingRoots?: ToolingRoots }} LicensePolicy
 * @typedef {LicensedPackage & { status: "allowed" | "dev-tooling" | "package-exception" | "rejected" }} LicenseVerdict
 * @typedef {{ importers: Map<string, string[]>, snapshots: Map<string, string[]>, platformRestricted: Set<string> }} LockfileGraph
 */

/**
 * Indique si une expression SPDX est satisfaite par l'ensemble de licences donné.
 * Gère OR, AND, les parenthèses et WITH (une exception n'est acceptée que si
 * l'expression complète « X WITH Y » figure dans l'ensemble).
 *
 * @param {string} expression
 * @param {ReadonlySet<string>} accepted
 * @returns {boolean}
 */
export function satisfies(expression, accepted) {
  const tokens = expression.replace(/[()]/g, " $& ").trim().split(/\s+/).filter(Boolean);
  let position = 0;

  /** @returns {boolean} */
  function parseOr() {
    let result = parseAnd();
    while (tokens[position]?.toUpperCase() === "OR") {
      position += 1;
      const right = parseAnd();
      result = result || right;
    }
    return result;
  }

  /** @returns {boolean} */
  function parseAnd() {
    let result = parseTerm();
    while (tokens[position]?.toUpperCase() === "AND") {
      position += 1;
      const right = parseTerm();
      result = result && right;
    }
    return result;
  }

  /** @returns {boolean} */
  function parseTerm() {
    const token = tokens[position];
    position += 1;
    if (token === "(") {
      const result = parseOr();
      position += 1;
      return result;
    }
    if (token === undefined) {
      return false;
    }
    if (tokens[position]?.toUpperCase() === "WITH") {
      const exception = tokens[position + 1] ?? "";
      position += 2;
      return accepted.has(`${token} WITH ${exception}`);
    }
    return accepted.has(token);
  }

  if (tokens.length === 0) {
    return false;
  }
  const result = parseOr();
  return result && position === tokens.length;
}

const PLATFORM_SUFFIX =
  /-(?:darwin|linux|win32|windows|freebsd|openbsd|android|sunos|aix)(?:-(?:x64|64|arm64|arm|ia32|x86|musl|gnu|gnueabihf|msvc))*$/;

/**
 * Nom affiché dans l'inventaire. Un binaire propre à une plateforme (champs `os`/`cpu`
 * de son package.json) reçoit un nom neutre, pour que l'inventaire soit identique
 * sous Windows, macOS et Linux. Sa licence reste contrôlée sous son vrai nom.
 *
 * @param {LicensedPackage} pkg
 * @returns {string}
 */
export function inventoryName(pkg) {
  if (!pkg.platformSpecific) {
    return pkg.name;
  }
  const neutral = pkg.name.startsWith("@")
    ? `${pkg.name.split("/")[0]}/*`
    : pkg.name.replace(PLATFORM_SUFFIX, "-*");
  return `${neutral} (binaire de plateforme)`;
}

const SUPPORTED_LOCKFILE_VERSION = "lockfileVersion: '9.0'";

/** @param {string} value */
function unquote(value) {
  const v = value.trim();
  return v.length >= 2 && (v[0] === "'" || v[0] === '"') && v.at(-1) === v[0] ? v.slice(1, -1) : v;
}

/**
 * Nom du paquet d'une clé du lockfile (« name@version(pairs) »).
 * @param {string} key
 */
export function packageNameOf(key) {
  const base = key.split("(")[0] ?? key;
  const at = base.lastIndexOf("@");
  return at > 0 ? base.slice(0, at) : base;
}

/**
 * Lignes d'une section de premier niveau (« name: ») jusqu'à la section suivante.
 * @param {string[]} lines
 * @param {string} name
 */
function sectionLines(lines, name) {
  const start = lines.indexOf(`${name}:`);
  if (start === -1) {
    return [];
  }
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (line !== "" && !line.startsWith(" ")) {
      break;
    }
    out.push(line);
  }
  return out;
}

/**
 * Clé cible d'une dépendance : « name@version », ou la clé réelle pour un alias (« alias: vrai-nom@version »).
 * @param {string} name
 * @param {string} version
 */
function dependencyKey(name, version) {
  return /^[^\d(][^(]*@\d/.test(version) ? version : `${name}@${version}`;
}

/**
 * Graphe des dépendances de pnpm-lock.yaml. Seul le format `lockfileVersion: '9.0'` est lu : tout autre format
 * est refusé plutôt que mal interprété (le contrôle de licences échoue alors).
 * - importers : projet → clés des dépendances de production (dependencies, optionalDependencies), hors liens
 *   de workspace ;
 * - snapshots : clé → clés de ses dépendances (dependencies, optionalDependencies, pairs résolus compris) ;
 * - platformRestricted : paquets limités à certaines plateformes (champs os, cpu ou libc).
 * @param {string} text
 * @returns {LockfileGraph}
 */
export function parseLockfileGraph(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== SUPPORTED_LOCKFILE_VERSION) {
    throw new Error(
      `pnpm-lock.yaml : format non pris en charge (${lines[0] ?? ""}), attendu ${SUPPORTED_LOCKFILE_VERSION}`,
    );
  }
  /** @type {Map<string, string[]>} */
  const importers = new Map();
  let importer = "";
  let kind = "";
  let dependency = "";
  for (const line of sectionLines(lines, "importers")) {
    const m = /^( *)(\S.*?):(?: (.*))?$/.exec(line);
    if (!m) {
      continue;
    }
    const [, indent = "", key = "", value] = m;
    if (indent.length === 2) {
      importer = unquote(key);
      importers.set(importer, []);
    } else if (indent.length === 4) {
      kind = key;
    } else if (indent.length === 6) {
      dependency = unquote(key);
    } else if (indent.length === 8 && key === "version" && value !== undefined) {
      const version = unquote(value);
      if (
        (kind === "dependencies" || kind === "optionalDependencies") &&
        !version.startsWith("link:")
      ) {
        importers.get(importer)?.push(dependencyKey(dependency, version));
      }
    }
  }
  /** @type {Map<string, string[]>} */
  const snapshots = new Map();
  let snapshot = "";
  for (const line of sectionLines(lines, "snapshots")) {
    const top = /^ {2}(\S.*?):(?: \{\})?$/.exec(line);
    if (top) {
      snapshot = unquote(top[1] ?? "");
      snapshots.set(snapshot, []);
      continue;
    }
    const section = /^ {4}(\S+):$/.exec(line);
    if (section) {
      kind = section[1] ?? "";
      continue;
    }
    const dep = /^ {6}(\S.*?): (.+)$/.exec(line);
    if (dep && (kind === "dependencies" || kind === "optionalDependencies")) {
      snapshots.get(snapshot)?.push(dependencyKey(unquote(dep[1] ?? ""), unquote(dep[2] ?? "")));
    }
  }
  /** @type {Set<string>} */
  const platformRestricted = new Set();
  let pkg = "";
  for (const line of sectionLines(lines, "packages")) {
    const top = /^ {2}(\S.*?):$/.exec(line);
    if (top) {
      pkg = packageNameOf(unquote(top[1] ?? ""));
    } else if (/^ {4}(os|cpu|libc): /.test(line)) {
      platformRestricted.add(pkg);
    }
  }
  return { importers, snapshots, platformRestricted };
}

/**
 * Noms des paquets d'exécution : fermeture des dépendances de production des projets dont le chemin commence par
 * `projectPrefix`, en s'arrêtant aux racines d'outillage (D-050). Une racine atteinte reste elle-même dans la
 * fermeture (contrôlée comme dépendance d'exécution : Metro peut en embarquer un fichier, cas de
 * `@expo/cli/build/metro-require/require.js`) ; seul son sous-arbre n'est pas parcouru. Un paquet du sous-arbre
 * atteint aussi par un chemin qui ne passe par aucune racine reste donc dans la fermeture.
 * @param {LockfileGraph} graph
 * @param {string} projectPrefix - ex. « apps/ »
 * @param {readonly string[]} toolingRoots
 * @returns {Set<string>}
 */
export function runtimeClosure(graph, projectPrefix, toolingRoots) {
  const roots = new Set(toolingRoots);
  /** @type {Set<string>} */
  const names = new Set();
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const stack = [];
  for (const [project, dependencies] of graph.importers) {
    if (project.startsWith(projectPrefix)) {
      stack.push(...dependencies);
    }
  }
  while (stack.length > 0) {
    const key = /** @type {string} */ (stack.pop());
    const name = packageNameOf(key);
    if (seen.has(key)) {
      continue;
    }
    const next = graph.snapshots.get(key);
    if (next === undefined) {
      throw new Error(`pnpm-lock.yaml : entrée de snapshot absente pour ${key}`);
    }
    seen.add(key);
    names.add(name);
    if (!roots.has(name)) {
      stack.push(...next);
    }
  }
  return names;
}

/**
 * Garde-fou : la fermeture calculée sans racines d'outillage doit correspondre à `pnpm licenses list --prod`.
 * Seule tolérance : un paquet limité à d'autres plateformes, non installé ici (absent de l'inventaire complet),
 * figure dans le lockfile mais pas dans la liste de pnpm.
 * @param {ReadonlySet<string>} lockfileNames - fermeture sans racines d'outillage
 * @param {ReadonlySet<string>} pnpmProdNames - noms de `pnpm licenses list --prod`
 * @param {ReadonlySet<string>} installedNames - noms de l'inventaire complet (`pnpm licenses list`)
 * @param {ReadonlySet<string>} platformRestricted
 * @returns {{ onlyLockfile: string[], onlyPnpm: string[] }}
 */
export function closureMismatch(lockfileNames, pnpmProdNames, installedNames, platformRestricted) {
  return {
    onlyLockfile: [...lockfileNames]
      .filter(
        (n) => !pnpmProdNames.has(n) && !(platformRestricted.has(n) && !installedNames.has(n)),
      )
      .sort(),
    onlyPnpm: [...pnpmProdNames].filter((n) => !lockfileNames.has(n)).sort(),
  };
}

/**
 * Évalue l'inventaire au regard de la politique.
 * Une licence « outil de développement » est refusée si le paquet fait partie
 * des dépendances de production d'une application.
 * Une exception par paquet (`allowedForPackages`) n'autorise sa licence que pour
 * les paquets nommés, jamais pour un autre paquet portant la même licence.
 *
 * @param {LicensedPackage[]} packages
 * @param {LicensePolicy} policy
 * @param {ReadonlySet<string>} appRuntimePackages noms des paquets de production des applications
 * @returns {LicenseVerdict[]}
 */
export function evaluate(packages, policy, appRuntimePackages) {
  const allowed = new Set(policy.allowed);
  const devTooling = new Set([...policy.allowed, ...policy.allowedForDevTooling]);
  const exceptions = policy.allowedForPackages ?? [];

  return packages.map((pkg) => {
    /** @type {LicenseVerdict["status"]} */
    let status = "rejected";
    if (satisfies(pkg.license, allowed)) {
      status = "allowed";
    } else if (!appRuntimePackages.has(pkg.name) && satisfies(pkg.license, devTooling)) {
      status = "dev-tooling";
    } else if (
      exceptions.some(
        (e) =>
          e.packages.includes(pkg.name) &&
          satisfies(pkg.license, new Set([...policy.allowed, e.license])),
      )
    ) {
      status = "package-exception";
    }
    return { ...pkg, status };
  });
}
