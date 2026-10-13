// Reuse the source of truth, including runtime validation; no generated/fictitious contracts.
export * from "../../api/src/admin/admin.schemas.ts";
export * from "../../api/src/admin-platform/admin-platform.schemas.ts";
export { adminDataRequestSchema } from "../../api/src/account/account.schemas.ts";
export { adminLiveEventSchema } from "../../api/src/live-events/live-events.schemas.ts";
export { weightsSchema, weightsInputSchema } from "../../api/src/matching/matching.schemas.ts";
export { meSchema, sessionGrantedSchema } from "../../api/src/auth/auth.schemas.ts";
export {
  adminSpeedMeetingSchema,
  removalInputSchema,
} from "../../api/src/speed-meetings/speed-meetings.schemas.ts";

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

export { campaignViewSchema } from "../../api/src/campaigns/campaigns.schemas.ts";
