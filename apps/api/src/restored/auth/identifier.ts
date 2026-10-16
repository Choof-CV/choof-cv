import { z } from "zod";

/** Identifiant de connexion : adresse électronique ou numéro de téléphone (CDC §6.1). */
export type Identifier = { type: "EMAIL"; value: string } | { type: "PHONE"; value: string };

const emailSchema = z.email().max(254);
const E164 = /^\+[1-9]\d{7,14}$/;
/** Numéro marocain national : 05, 06 ou 07 suivi de 8 chiffres (marché initial, CDC §2). */
const MOROCCAN_NATIONAL = /^0([5-7]\d{8})$/;

/**
 * Normalise la saisie : adresse en minuscules ; téléphone au format E.164, un numéro national
 * marocain étant converti en +212. Renvoie `null` si la saisie n'est ni l'un ni l'autre.
 */
export function normalizeIdentifier(raw: string): Identifier | null {
  const value = raw.trim();
  if (value.includes("@")) {
    const email = value.toLowerCase();
    return emailSchema.safeParse(email).success ? { type: "EMAIL", value: email } : null;
  }
  let phone = value.replace(/[\s.\-()]/g, "");
  if (phone.startsWith("00")) {
    phone = `+${phone.slice(2)}`;
  }
  const national = MOROCCAN_NATIONAL.exec(phone);
  if (national) {
    phone = `+212${national[1] ?? ""}`;
  }
  return E164.test(phone) ? { type: "PHONE", value: phone } : null;
}

/** Forme masquée pour les réponses et le journal : aucune donnée personnelle complète. */
export function maskIdentifier(identifier: Identifier): string {
  if (identifier.type === "EMAIL") {
    const [local = "", domain = ""] = identifier.value.split("@");
    return `${local.slice(0, 1)}***@${domain}`;
  }
  return `${identifier.value.slice(0, 4)}${"*".repeat(Math.max(identifier.value.length - 6, 0))}${identifier.value.slice(-2)}`;
}
