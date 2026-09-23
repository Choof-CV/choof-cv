// @ts-check

/**
 * @typedef {{ name: string, versions: string[], license: string }} LicensedPackage
 * @typedef {{ allowed: string[], allowedForDevTooling: string[] }} LicensePolicy
 * @typedef {{ name: string, versions: string[], license: string, status: "allowed" | "dev-tooling" | "rejected" }} LicenseVerdict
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

/**
 * Évalue l'inventaire au regard de la politique.
 * Une licence « outil de développement » est refusée si le paquet fait partie
 * des dépendances de production d'une application.
 *
 * @param {LicensedPackage[]} packages
 * @param {LicensePolicy} policy
 * @param {ReadonlySet<string>} appRuntimePackages noms des paquets de production des applications
 * @returns {LicenseVerdict[]}
 */
export function evaluate(packages, policy, appRuntimePackages) {
  const allowed = new Set(policy.allowed);
  const devTooling = new Set([...policy.allowed, ...policy.allowedForDevTooling]);

  return packages.map((pkg) => {
    /** @type {LicenseVerdict["status"]} */
    let status = "rejected";
    if (satisfies(pkg.license, allowed)) {
      status = "allowed";
    } else if (!appRuntimePackages.has(pkg.name) && satisfies(pkg.license, devTooling)) {
      status = "dev-tooling";
    }
    return { name: pkg.name, versions: pkg.versions, license: pkg.license, status };
  });
}
