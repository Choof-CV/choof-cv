import { z } from "zod";
import { labelled, line } from "../candidate-profile/candidate-profile.schemas.js";
import { normalizeIdentifier } from "../auth/identifier.js";

/** Tranches d'effectif PROVISOIRES (§7.1 « taille » ; échelle à confirmer : O-040). */
export const COMPANY_SIZES = ["SIZE_1_9", "SIZE_10_49", "SIZE_50_249", "SIZE_250_PLUS"] as const;

/** Vérification par l'administrateur (§7.1, §10) : en attente, vérifiée, refusée, restreinte. */
export const VERIFICATION_STATUSES = ["PENDING", "VERIFIED", "REJECTED", "RESTRICTED"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** Texte sur plusieurs lignes : retours à la ligne et tabulations admis, autres caractères de contrôle refusés. */
export const paragraph = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => ![...value].some(isForbiddenControl), { message: "control_characters" });

/** Caractère de contrôle interdit (C0 et DEL), hors tabulation et retours à la ligne. */
function isForbiddenControl(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f;
}

const httpsUrl = z
  .string()
  .trim()
  .max(300)
  .regex(/^https:\/\/\S+$/, { message: "https_url" });

/**
 * Téléphone professionnel : E.164, ou numéro marocain national (même règle que l'inscription), converti en +212
 * par `normalizeCompanyInput`. Pas de transformation Zod : le schéma reste publiable dans l'OpenAPI.
 */
const phone = z
  .string()
  .max(32)
  .refine((value) => normalizeIdentifier(value)?.type === "PHONE", { message: "invalid_phone" });

/**
 * Fiche entreprise et représentant (§7.1), remplacement complet (création : POST ; modification : PUT). Objet
 * strict : un identifiant d'entreprise, de recruteur ou de propriétaire envoyé est refusé (400). Obligatoires :
 * raison sociale, secteur, ville, présentation et le représentant (nom, fonction, téléphone, adresse électronique
 * professionnelle). Le logo a ses propres routes.
 */
export const companyInputSchema = z.strictObject({
  name: line(150),
  sectorId: z.uuid(),
  cityId: z.uuid(),
  sizeRange: z.enum(COMPANY_SIZES).nullable().default(null),
  description: paragraph(3000),
  websiteUrl: httpsUrl.nullable().default(null),
  socialUrls: z
    .array(httpsUrl)
    .max(5)
    .default([])
    .refine((urls) => new Set(urls).size === urls.length, { message: "duplicates" }),
  representative: z.strictObject({
    firstName: line(100),
    lastName: line(100),
    jobTitle: line(100),
    professionalEmail: z.email().max(254),
    professionalPhone: phone,
  }),
});
export type CompanyInput = z.output<typeof companyInputSchema>;

/** Adresse électronique en minuscules et téléphone au format E.164, avant enregistrement. */
export function normalizeCompanyInput(input: CompanyInput): CompanyInput {
  const phoneNumber = normalizeIdentifier(input.representative.professionalPhone);
  return {
    ...input,
    representative: {
      ...input.representative,
      professionalEmail: input.representative.professionalEmail.toLowerCase(),
      professionalPhone:
        phoneNumber?.type === "PHONE" ? phoneNumber.value : input.representative.professionalPhone,
    },
  };
}

// Réponse (documentation OpenAPI).
const reference = z.object(labelled);
export const companySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  sector: reference.nullable(),
  city: z.object({ ...labelled, regionId: z.uuid() }).nullable(),
  sizeRange: z.enum(COMPANY_SIZES).nullable(),
  description: z.string().nullable(),
  websiteUrl: z.string().nullable(),
  socialUrls: z.array(z.string()),
  logo: z
    .object({ mimeType: z.string(), width: z.int(), height: z.int(), updatedAt: z.string() })
    .nullable(),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  verifiedAt: z.string().nullable(),
  /** Motif d'un refus ou d'une restriction par l'administration (Lot 3.K) ; `null` sinon. */
  verificationReason: z.string().nullable(),
  representative: z.object({
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    jobTitle: z.string().nullable(),
    professionalEmail: z.string().nullable(),
    professionalPhone: z.string().nullable(),
  }),
  /** Publication : offres ouvertes, et plafond tant que l'entreprise n'est pas vérifiée (`null` : aucun). */
  publication: z.object({
    openOffers: z.int(),
    unverifiedMaxOpenOffers: z.int().nullable(),
  }),
  /** Le recruteur connecté est le représentant : lui seul modifie la fiche et gère l'équipe (§7.2). */
  isRepresentative: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CompanyView = z.infer<typeof companySchema>;
