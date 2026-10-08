import { z } from "zod";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { paragraph } from "../recruiter/company.schemas.js";

// Compte de la session (Lot 10) : préférence de langue (§6.1, §13), droits sur les données (§11, §15).

export const LANGUAGES = ["fr", "ar"] as const;
/**
 * Préférences du compte : langue (§6.1, §13) ; push par catégorie (§5 « contrôle sur … ses notifications »), les
 * notifications restant visibles dans l'application.
 */
export const preferencesSchema = z.strictObject({
  language: z.enum(LANGUAGES).nullable(),
  push: z.strictObject({
    messages: z.boolean(),
    invitations: z.boolean(),
    speedMeetings: z.boolean(),
  }),
});
export type Preferences = z.output<typeof preferencesSchema>;

/** Confirmation par le mot de passe (action sensible, §11). */
export const deletionRequestSchema = z.strictObject({ password: z.string().min(1).max(128) });

export const DATA_REQUEST_KINDS = ["EXPORT", "DELETION"] as const;
export const DATA_REQUEST_STATUSES = ["PENDING", "COMPLETED", "CANCELLED"] as const;

export const dataRequestSchema = z.object({
  id: z.uuid(),
  kind: z.enum(DATA_REQUEST_KINDS),
  status: z.enum(DATA_REQUEST_STATUSES),
  createdAt: z.string(),
  handledAt: z.string().nullable(),
});
export type DataRequestView = z.infer<typeof dataRequestSchema>;

export const adminDataRequestSchema = dataRequestSchema.extend({
  userId: z.uuid().nullable(),
  userRole: z.enum(["CANDIDATE", "RECRUITER"]),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  note: z.string().nullable(),
});
export type AdminDataRequestView = z.infer<typeof adminDataRequestSchema>;

export const adminDataRequestsQuerySchema = z.strictObject({
  kind: z.enum(DATA_REQUEST_KINDS).optional(),
  status: z.enum(DATA_REQUEST_STATUSES).optional(),
  ...pageQuery,
});
export type AdminDataRequestsQuery = z.output<typeof adminDataRequestsQuerySchema>;
export const cancelDataRequestSchema = z.strictObject({ reason: paragraph(1000) });
