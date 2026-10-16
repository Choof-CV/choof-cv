// Reuse the source of truth, including runtime validation; no generated/fictitious contracts.
export * from "../../api/src/restored/admin/admin.schemas.ts";
export * from "../../api/src/restored/admin-platform/admin-platform.schemas.ts";
export { adminDataRequestSchema } from "../../api/src/restored/account/account.schemas.ts";
export {
  weightsSchema,
  weightsInputSchema,
} from "../../api/src/restored/matching/matching.schemas.ts";
import { z } from "zod";
export const sessionGrantedSchema = z.object({ token: z.string().min(1), expiresAt: z.string() });
export const meSchema = z.object({
  id: z.uuid(),
  role: z.enum(["candidate", "recruiter", "admin", "moderator"]),
  email: z.email(),
  createdAt: z.string(),
});
export {
  adminSpeedMeetingSchema,
  removalInputSchema,
} from "../../api/src/restored/speed-meetings/speed-meetings.schemas.ts";

export interface Schema<T> {
  parse(value: unknown): T;
}
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
export type StaffRole = "ADMIN" | "MODERATOR";
export interface StaffSession {
  token: string;
  user: {
    id: string;
    role: StaffRole;
    email: string | null;
    phone: string | null;
    createdAt: string;
  };
}

export { campaignViewSchema } from "../../api/src/restored/campaigns/campaigns.schemas.ts";
