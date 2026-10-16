import { z } from "zod";

export const accountSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["recruiter", "candidate", "admin", "moderator"]),
  city: z.string(),
  skills: z.array(z.string()),
  urgentConsent: z.boolean(),
  companyVerified: z.boolean().optional(),
  companyName: z.string().optional(),
});
export type Account = z.infer<typeof accountSchema>;
export const DEMO_ACCOUNTS: Account[] = [
  {
    id: "recruiter",
    name: "Hiba · Entreprise démo",
    role: "recruiter",
    city: "Casablanca",
    skills: [],
    urgentConsent: false,
  },
  {
    id: "amina",
    name: "Amina · Candidate démo",
    role: "candidate",
    city: "Casablanca",
    skills: ["vente", "accueil"],
    urgentConsent: true,
  },
  {
    id: "youssef",
    name: "Youssef · Candidat démo",
    role: "candidate",
    city: "Casablanca",
    skills: ["vente", "logistique"],
    urgentConsent: true,
  },
  {
    id: "salma",
    name: "Salma · Candidate démo",
    role: "candidate",
    city: "Rabat",
    skills: ["informatique"],
    urgentConsent: false,
  },
];
export const createMeetingSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    company: z.string().trim().min(2).max(120),
    description: z.string().trim().max(2000).default(""),
    city: z.string().trim().min(2).max(80),
    mode: z.enum(["remote", "in_person"]),
    location: z.string().trim().max(200).default(""),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    durationMinutes: z.number().int().min(1).max(60),
    capacity: z.number().int().min(1).max(100),
    urgent: z.boolean(),
    access: z.enum(["public", "invitation"]),
    skills: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
    targetCity: z.string().trim().max(80).default(""),
  })
  .strict()
  .superRefine((value, ctx) => {
    const duration = Date.parse(value.endsAt) - Date.parse(value.startsAt);
    if (duration < value.capacity * value.durationMinutes * 60_000) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Insufficient slots" });
    }
    if (value.mode === "in_person" && !value.location) {
      ctx.addIssue({ code: "custom", path: ["location"], message: "Location required" });
    }
  });
export type MeetingInput = z.infer<typeof createMeetingSchema>;
export const decisionSchema = z.enum(["shortlisted", "follow_up", "hired", "rejected", "review"]);
export type Decision = z.infer<typeof decisionSchema>;
export const registrationSchema = z.object({
  id: z.string(),
  candidateId: z.string(),
  registeredAt: z.iso.datetime(),
  status: z.enum(["confirmed", "waitlisted", "withdrawn", "completed", "absent"]),
  slot: z.number().int().nonnegative().nullable(),
  checkedInAt: z.iso.datetime().nullable(),
  decision: decisionSchema.nullable(),
  note: z.string().max(2000),
});
export type Registration = z.infer<typeof registrationSchema>;
export const meetingSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  title: z.string(),
  company: z.string(),
  description: z.string(),
  city: z.string(),
  mode: z.enum(["remote", "in_person"]),
  location: z.string(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number(),
  capacity: z.number(),
  urgent: z.boolean(),
  access: z.enum(["public", "invitation"]),
  skills: z.array(z.string()),
  targetCity: z.string(),
  status: z.enum(["published", "open", "closed", "cancelled"]),
  createdAt: z.iso.datetime(),
  invitedIds: z.array(z.string()),
  registrations: z.array(registrationSchema),
  activeRegistrationId: z.string().nullable(),
  activeStartedAt: z.iso.datetime().nullable(),
});
export type Meeting = z.infer<typeof meetingSchema>;
export const noticeSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  meetingId: z.string(),
  kind: z.enum([
    "urgent",
    "invitation",
    "confirmed",
    "promoted",
    "reminder",
    "opening_reminder",
    "called",
    "decision",
    "cancelled",
  ]),
  createdAt: z.iso.datetime(),
  read: z.boolean(),
  key: z.string(),
});
export const stateSchema = z.object({
  version: z.literal(1),
  accounts: z.array(accountSchema).default(DEMO_ACCOUNTS),
  meetings: z.array(meetingSchema),
  notices: z.array(noticeSchema),
  audit: z.array(
    z.object({
      at: z.iso.datetime(),
      actor: z.string(),
      action: z.string(),
      meetingId: z.string(),
    }),
  ),
});
export type MeetingState = z.infer<typeof stateSchema>;
export const freshState = (): MeetingState => ({
  version: 1,
  accounts: structuredClone(DEMO_ACCOUNTS),
  meetings: [],
  notices: [],
  audit: [],
});
