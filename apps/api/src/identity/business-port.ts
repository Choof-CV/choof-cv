import type { Account } from "../speed-meetings/model.js";
export const BUSINESS_PORT = Symbol("BUSINESS_PORT");
export interface BusinessPort {
  consentDocuments?(language: "fr"|"ar"): Promise<{items: import("./legal-documents.js").ConsentDocument[]}>;
  verifyCompany?(actor: Account, ownerId: string, status: "verified" | "rejected", reason: string): Promise<{ok: true}>;
  companyOwner(actor: Account): Promise<{ ownerId: string; isOwner: boolean }>;
  preferences(actor: Account): Promise<{
    language: "fr" | "ar" | null;
    push: { messages: boolean; invitations: boolean; speedMeetings: boolean };
  }>;
  setPreferences(
    actor: Account,
    input: {
      language: "fr" | "ar" | null;
      push: { messages: boolean; invitations: boolean; speedMeetings: boolean };
    },
  ): Promise<{
    language: "fr" | "ar" | null;
    push: { messages: boolean; invitations: boolean; speedMeetings: boolean };
  }>;
  publication(
    actor: Account,
  ): Promise<{ openOffers: number; unverifiedMaxOpenOffers: number | null }>;
  unread(
    actor: Account,
  ): Promise<{ unread: number; unreadMessages: number; unreadSpeedMeetings: number }>;
  cursor(actor: Account, id: string): Promise<{ at: string; id: string } | null>;
  notifications(
    actor: Account,
    query: { before?: { at: string; id: string }; unreadOnly: boolean; limit: number },
  ): Promise<
    { data: Record<string, unknown> & { id: string; createdAt: string }; sortAt: string }[]
  >;
  read(actor: Account, id: string): Promise<{ notification: Record<string, unknown> }>;
  readAll(actor: Account): Promise<void>;
}
