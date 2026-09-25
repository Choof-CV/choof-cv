// @ts-check

/**
 * @typedef {{ name: string, versions: string[], license: string, platformSpecific?: boolean }} LicensedPackage
 * @typedef {{ license: string, packages: string[], decision: string, reason: string }} PackageLicenseException
 * @typedef {{ allowed: string[], allowedForDevTooling: string[], allowedForPackages?: PackageLicenseException[] }} LicensePolicy
 * @typedef {LicensedPackage & { status: "allowed" | "dev-tooling" | "package-exception" | "rejected" }} LicenseVerdict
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
