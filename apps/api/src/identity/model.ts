import { z } from "zod";
export const LEGAL_VERSION = "2026-10-07";
export const emailSchema = z.email().trim().toLowerCase().max(254);
export const passwordSchema = z.string().min(12).max(128);
export const signupSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: z.string().trim().min(2).max(120),
    role: z.enum(["candidate", "recruiter"]),
    language: z.enum(["fr", "ar"]),
    termsVersion: z.literal(LEGAL_VERSION),
    privacyVersion: z.literal(LEGAL_VERSION),
    processingConsent: z.literal(true),
    consentDocuments: z
      .strictObject({ terms: z.uuid(), privacy: z.uuid(), dataProcessing: z.uuid() })
      .optional(),
  })
  .strict();
export const loginSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(128) })
  .strict();
export const challengeRequestSchema = z.object({ email: emailSchema }).strict();
export const verifySchema = z
  .object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) })
  .strict();
export const resetSchema = verifySchema.extend({ password: passwordSchema }).strict();
export const candidateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    city: z.string().trim().min(2).max(80),
    title: z.string().trim().max(120),
    skills: z.array(z.string().trim().min(1).max(50)).max(30),
    urgentConsent: z.boolean(),
    language: z.enum(["fr", "ar"]),
  })
  .strict();
export const companyProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    companyName: z.string().trim().min(2).max(120),
    city: z.string().trim().min(2).max(80),
    sector: z.string().trim().min(2).max(80),
    representativeFunction: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(8).max(30),
    description: z.string().trim().max(2000),
    language: z.enum(["fr", "ar"]),
  })
  .strict();
export const companyDecisionSchema = z
  .object({ status: z.enum(["verified", "rejected"]), reason: z.string().trim().min(3).max(1000) })
  .strict();
export type Signup = z.infer<typeof signupSchema>;
