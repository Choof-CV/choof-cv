import { z } from "zod";
import { PUBLIC_ROLES, ROLES } from "./auth.constants.js";
import { normalizeIdentifier } from "./identifier.js";

/** Adresse électronique ou numéro de téléphone, normalisé ; code d'erreur `invalid_identifier`. */
const identifier = z
  .string()
  .max(254)
  .transform((value, context) => {
    const normalized = normalizeIdentifier(value);
    if (normalized === null) {
      context.addIssue({ code: "custom", message: "invalid_identifier" });
      return z.NEVER;
    }
    return normalized;
  });

/** Mot de passe : 8 à 128 caractères (haché par scrypt, jamais stocké ni journalisé). */
const newPassword = z.string().min(8).max(128);

export const CONSENT_KINDS = ["TERMS", "PRIVACY", "DATA_PROCESSING"] as const;
export const consentDocumentsSchema = z.strictObject({
  TERMS: z.uuid().nullable(),
  PRIVACY: z.uuid().nullable(),
  DATA_PROCESSING: z.uuid().nullable(),
});
export type ConsentDocuments = z.infer<typeof consentDocumentsSchema>;
export const consentSnapshotSchema = z.object({
  id: z.uuid(),
  kind: z.enum(CONSENT_KINDS),
  language: z.enum(["fr", "ar"]),
  version: z.int().positive(),
  title: z.string(),
  body: z.string(),
  bodySha256: z.string(),
});
export const consentSnapshotsSchema = z.object({ items: z.array(consentSnapshotSchema) });

export const registerSchema = z.object({
  // Inscription publique : jamais un rôle d'administration (refusé : 400).
  role: z.enum(PUBLIC_ROLES),
  identifier,
  password: newPassword,
  // Consentements obligatoires (CDC §6.1) : chacun doit être explicitement accepté.
  consents: z.object({
    terms: z.literal(true),
    privacy: z.literal(true),
    dataProcessing: z.literal(true),
  }),
  // Langue des textes légaux affichés (Lot 10.B) : la version acceptée est enregistrée dans cette langue.
  language: z.enum(["fr", "ar"]).optional(),
  // Exact immutable versions displayed before acceptance. Omission never binds to a later publication.
  consentDocuments: consentDocumentsSchema.optional(),
  // Origine (§14, A14) : code de source du lien d'inscription (ex. « salon-casablanca »). Une valeur non conforme
  // est ignorée, jamais refusée : un lien modifié ne doit pas empêcher l'inscription.
  source: z.string().max(200).optional(),
});

export const verifySchema = z.object({
  identifier,
  code: z.string().regex(/^\d{6}$/),
});

export const resendSchema = z.object({ identifier });

/** Récupération du mot de passe (§9.2) : demande d'un code, puis nouveau mot de passe avec ce code. */
export const forgotPasswordSchema = z.object({ identifier });
export const resetPasswordSchema = z.object({
  identifier,
  code: z.string().regex(/^\d{6}$/),
  password: newPassword,
});

export const loginSchema = z.object({
  identifier,
  password: z.string().min(1).max(128),
});

// Schémas de réponse (documentation OpenAPI).
const userSchema = z.object({
  id: z.uuid(),
  role: z.enum(ROLES),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  createdAt: z.string(),
});

export const verificationPendingSchema = z.object({
  verification: z.object({
    channel: z.enum(["EMAIL", "SMS"]),
    destination: z.string(),
    expiresInSeconds: z.number().int(),
    resendAvailableInSeconds: z.number().int(),
  }),
});

export const sessionGrantedSchema = z.object({
  session: z.object({ token: z.string(), expiresAt: z.string() }),
  user: userSchema,
});

export const meSchema = z.object({ user: userSchema });
