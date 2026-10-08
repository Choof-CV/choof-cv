import { describe, expect, it } from "vitest";
import { deletionRequestSchema, preferencesSchema } from "../src/account/account.schemas.js";
import {
  announcementInputSchema,
  approveProposalSchema,
  bannerInputSchema,
  contentPageInputSchema,
  referentialCreateSchema,
  settingsInputSchema,
} from "../src/admin-platform/admin-platform.schemas.js";
import { forgotPasswordSchema, resetPasswordSchema } from "../src/auth/auth.schemas.js";
import type { PendingPush } from "../src/notifications/notifications.repository.js";
import { pushMessageFor } from "../src/notifications/push-dispatcher.js";
import {
  discoveryQuerySchema,
  REPEAT_MAX_VIEWS,
  REPEAT_WINDOW,
} from "../src/recruiter/recruiter-discovery.schemas.js";

// Lot 10 : règles d'entrée des écarts MVP (récupération, compte, administration, fil de découverte, push).

const ID = "6f1c1b0e-8a7b-4c39-9f0e-2c1d3b4a5e6f";
const SETTINGS = {
  videoCv: { minDurationSeconds: 30, maxDurationSeconds: 90 },
  messaging: {
    maxMessagesPerMinute: 20,
    maxUnansweredMessages: 5,
    maxNewConversationsPerDay: null,
    maxReportsPerDay: 20,
  },
  recruiter: { unverifiedMaxOpenOffers: null, dailyInvitationLimit: 20 },
  app: { minVersionIos: "1.0.0", minVersionAndroid: null },
};

describe("Lot 10 : récupération du mot de passe et compte", () => {
  it("code à 6 chiffres et nouveau mot de passe de 8 caractères au moins ; identifiant normalisé", () => {
    expect(forgotPasswordSchema.parse({ identifier: " Alice@Example.com " }).identifier).toEqual({
      type: "EMAIL",
      value: "alice@example.com",
    });
    expect(
      resetPasswordSchema.safeParse({
        identifier: "a@example.com",
        code: "123456",
        password: "12345678",
      }).success,
    ).toBe(true);
    expect(
      resetPasswordSchema.safeParse({
        identifier: "a@example.com",
        code: "12345",
        password: "12345678",
      }).success,
    ).toBe(false);
    expect(
      resetPasswordSchema.safeParse({
        identifier: "a@example.com",
        code: "123456",
        password: "court",
      }).success,
    ).toBe(false);
  });

  it("préférences : langue FR/AR ou aucune, push par catégorie, objet strict ; suppression : mot de passe exigé", () => {
    const push = { messages: true, invitations: false, speedMeetings: true };
    expect(preferencesSchema.safeParse({ language: "ar", push }).success).toBe(true);
    expect(preferencesSchema.safeParse({ language: null, push }).success).toBe(true);
    expect(preferencesSchema.safeParse({ language: "en", push }).success).toBe(false);
    expect(preferencesSchema.safeParse({ language: "fr", push, userId: ID }).success).toBe(false);
    expect(deletionRequestSchema.safeParse({}).success).toBe(false);
    expect(deletionRequestSchema.safeParse({ password: "x", userId: ID }).success).toBe(false);
  });
});

describe("Lot 10 : administration", () => {
  it("paramètres : remplacement complet, durées cohérentes, versions x.y.z, null = aucune limite", () => {
    expect(settingsInputSchema.safeParse(SETTINGS).success).toBe(true);
    expect(
      settingsInputSchema.safeParse({
        ...SETTINGS,
        videoCv: { minDurationSeconds: 90, maxDurationSeconds: 30 },
      }).success,
    ).toBe(false);
    expect(
      settingsInputSchema.safeParse({
        ...SETTINGS,
        app: { minVersionIos: "1.0", minVersionAndroid: null },
      }).success,
    ).toBe(false);
    expect(settingsInputSchema.safeParse({ ...SETTINGS, recruiter: undefined }).success).toBe(
      false,
    );
    expect(
      settingsInputSchema.safeParse({
        ...SETTINGS,
        messaging: { ...SETTINGS.messaging, maxMessagesPerMinute: 0 },
      }).success,
    ).toBe(false);
  });

  it("référentiels, compétences proposées, contenus, bannières, communications : entrées strictes", () => {
    expect(
      referentialCreateSchema.parse({ code: "TEST_X", labelFr: "X", labelAr: "س" }),
    ).toMatchObject({
      sortOrder: 0,
      isActive: true,
    });
    expect(
      referentialCreateSchema.safeParse({
        code: "TEST_X",
        labelFr: "X",
        labelAr: "س",
        synonymsFr: ["a", "a"],
      }).success,
    ).toBe(false);
    expect(
      referentialCreateSchema.safeParse({ code: "TEST_X", labelFr: "", labelAr: "س" }).success,
    ).toBe(false);
    expect(approveProposalSchema.safeParse({ skillId: ID }).success).toBe(true);
    expect(
      approveProposalSchema.safeParse({ skill: { code: "TEST_K", labelFr: "K", labelAr: "ك" } })
        .success,
    ).toBe(true);
    expect(
      approveProposalSchema.safeParse({ skill: { code: "TEST_K", labelFr: "K" } }).success,
    ).toBe(false);
    expect(
      contentPageInputSchema.safeParse({ title: "T", body: " ", published: true }).success,
    ).toBe(false);
    const now = Date.now();
    expect(
      bannerInputSchema.safeParse({
        audience: "ALL",
        language: "fr",
        title: "T",
        startsAt: new Date(now).toISOString(),
        endsAt: new Date(now - 1).toISOString(),
      }).success,
    ).toBe(false);
    expect(
      announcementInputSchema.parse({ audience: "RECRUITER", title: "T", body: "B" }).push,
    ).toBe(false);
    expect(
      announcementInputSchema.safeParse({ audience: "ADMIN", title: "T", body: "B" }).success,
    ).toBe(false);
  });
});

describe("Lot 10 : fil de découverte et push", () => {
  it("anti-répétition : valeurs provisoires O-051, paramètre includeSeen", () => {
    expect([REPEAT_MAX_VIEWS, REPEAT_WINDOW]).toEqual([3, "7 days"]);
    expect(discoveryQuerySchema.parse({ includeSeen: "true" }).includeSeen).toBe(true);
    expect(discoveryQuerySchema.safeParse({ includeSeen: "oui" }).success).toBe(false);
  });

  it("communication de l'administration : push avec son titre et un texte court", () => {
    const pending: PendingPush = {
      id: "n1",
      user_id: "u1",
      type: "ANNOUNCEMENT",
      data: { title: "Nouveauté", body: "x".repeat(400) },
      conversation_id: null,
      invitation_id: null,
      speed_meeting_id: null,
      push_attempts: 0,
      push_allowed: true,
    };
    const message = pushMessageFor(pending);
    expect(message?.title).toBe("Nouveauté");
    expect(message?.body.length).toBe(180);
    expect(pushMessageFor({ ...pending, data: {} })).toBeNull();
    expect(pushMessageFor({ ...pending, type: "SKILL_PROPOSAL" })).toBeNull();
    expect(pushMessageFor({ ...pending, type: "JOB_OFFER_REMOVED" })).toBeNull();
  });
});
