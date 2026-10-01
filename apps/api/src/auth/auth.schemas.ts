import { z } from "zod";
import { ROLES } from "./auth.constants.js";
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

export const registerSchema = z.object({
  role: z.enum(ROLES),
  identifier,
  password: newPassword,
  // Consentements obligatoires (CDC §6.1) : chacun doit être explicitement accepté.
  consents: z.object({
    terms: z.literal(true),
    privacy: z.literal(true),
    dataProcessing: z.literal(true),
  }),
});

export const verifySchema = z.object({
  identifier,
  code: z.string().regex(/^\d{6}$/),
});

export const resendSchema = z.object({ identifier });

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
