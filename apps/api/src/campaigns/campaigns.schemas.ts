import { z } from "zod";
import { pageQuery } from "../candidate-jobs/pagination.js";
export const CAMPAIGN_KINDS = [
  "RECRUITMENT",
  "RECRUITMENT_DAY",
  "EMPLOYER_BRAND",
  "TRAINING",
  "EMPLOYMENT_EVENT",
] as const;
export const CAMPAIGN_STATUSES = ["DRAFT", "PUBLISHED", "PAUSED", "CLOSED", "REMOVED"] as const;
const id = z.uuid().nullable().default(null);
export const campaignCriteriaSchema = z.strictObject({
  occupationId: id,
  cityId: id,
  contractTypeId: id,
  skillIds: z
    .array(z.uuid())
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length)
    .default([]),
  minExperienceYears: z.int().min(0).max(50).nullable().default(null),
  availableBy: z.iso.date().nullable().default(null),
});
export const campaignInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(1000),
  kind: z.enum(CAMPAIGN_KINDS),
  sponsored: z.boolean().default(false),
  endsAt: z.iso.datetime({ offset: true }),
  action: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("COMPANY") }),
    z.strictObject({ kind: z.literal("JOB"), id: z.uuid() }),
    z.strictObject({ kind: z.literal("SPEED_MEETING"), id: z.uuid() }),
  ]),
  criteria: campaignCriteriaSchema,
});
export type CampaignInput = z.output<typeof campaignInputSchema>;
export const campaignsQuerySchema = z.strictObject({
  ...pageQuery,
  companyId: z.uuid().optional(),
});
export type CampaignQuery = z.output<typeof campaignsQuerySchema>;
export const campaignEventSchema = z.strictObject({
  kind: z.enum(["IMPRESSION", "VIEW", "CLICK"]),
});
export const campaignStateSchema = z.strictObject({
  status: z.enum(["PUBLISHED", "PAUSED", "CLOSED"]),
});
export const campaignRemoveSchema = z.strictObject({ reason: z.string().trim().min(1).max(1000) });
export const campaignViewSchema = z.object({
  id: z.uuid(),
  company: z.object({ id: z.uuid(), name: z.string(), hasLogo: z.boolean() }),
  title: z.string(),
  body: z.string(),
  kind: z.enum(CAMPAIGN_KINDS),
  sponsored: z.boolean(),
  status: z.enum(CAMPAIGN_STATUSES),
  endsAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  criteria: campaignCriteriaSchema,
  action: z.object({ kind: z.enum(["COMPANY", "JOB", "SPEED_MEETING"]), id: z.uuid() }),
  /** Médias facultatifs (§7.5) : lus par les routes `…/image`, `…/video`, `…/thumbnail`. */
  media: z.object({
    image: z.object({ mimeType: z.string(), width: z.int(), height: z.int() }).nullable(),
    video: z
      .object({
        status: z.enum(["PROCESSING", "READY", "FAILED"]),
        durationMs: z.int(),
        width: z.int(),
        height: z.int(),
        /** Streaming adaptatif disponible (`…/media/video/stream.m3u8`) ; sinon lecture progressive. */
        hasStream: z.boolean(),
      })
      .nullable(),
  }),
});
export type CampaignView = z.infer<typeof campaignViewSchema>;
export const campaignMetricsSchema = z.object({
  impressions: z.int(),
  views: z.int(),
  clicks: z.int(),
  applications: z.int(),
  registrations: z.int(),
  cost: z.null(),
});
