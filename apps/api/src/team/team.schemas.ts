import { z } from "zod";
import { line } from "../candidate-profile/candidate-profile.schemas.js";
import { paragraph } from "../recruiter/company.schemas.js";

/**
 * Équipe de l'entreprise et partage de profils (CDC §7.2 « partager dans l'équipe »). Plusieurs recruteurs par
 * entreprise, invités par e-mail (règle validée le 13/10/2026) ; mêmes droits pour tous, sauf la fiche et
 * l'équipe, gérées par le représentant.
 */
export const teamInvitationInputSchema = z.strictObject({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/),
});

/** Acceptation : le collègue indique son nom et sa fonction, visibles de son équipe. */
export const acceptInvitationInputSchema = z.strictObject({
  firstName: line(100),
  lastName: line(100),
  jobTitle: line(100),
});

export const teamShareInputSchema = z.strictObject({
  videoCvId: z.uuid(),
  toUserId: z.uuid(),
  note: paragraph(500).nullable().default(null),
});

export const sharesQuerySchema = z.object({
  box: z.enum(["received", "sent"]).default("received"),
});

export const teamMemberSchema = z.object({
  userId: z.uuid(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  jobTitle: z.string().nullable(),
  isRepresentative: z.boolean(),
  isMe: z.boolean(),
});

export const teamInvitationSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  status: z.enum(["PENDING", "ACCEPTED", "DECLINED", "REVOKED"]),
  createdAt: z.string(),
});

export const teamSchema = z.object({
  members: z.array(teamMemberSchema),
  /** Invitations en attente (représentant seulement ; vide pour les autres membres). */
  invitations: z.array(teamInvitationSchema),
  canManage: z.boolean(),
});
export type TeamView = z.infer<typeof teamSchema>;

/** Invitation reçue par le recruteur connecté (adresse de son compte vérifié). */
export const receivedInvitationSchema = z.object({
  id: z.uuid(),
  company: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.string(),
});
export type ReceivedInvitationView = z.infer<typeof receivedInvitationSchema>;

export const teamShareSchema = z.object({
  id: z.uuid(),
  videoCvId: z.uuid(),
  candidate: z.object({
    firstName: z.string(),
    lastName: z.string(),
    headline: z.string().nullable(),
  }),
  from: z.string(),
  to: z.string(),
  note: z.string().nullable(),
  createdAt: z.string(),
  read: z.boolean(),
});
export type TeamShareView = z.infer<typeof teamShareSchema>;
