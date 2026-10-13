import { describe, expect, it } from "vitest";
import { checkAttachment, imageFilename } from "../src/messaging/attachments.js";
import {
  conversationSchema,
  messageSchema,
  reportInputSchema,
  closedReason,
} from "../src/messaging/messaging.schemas.js";
import { conversationView, messageView } from "../src/messaging/messaging.service.js";
import type { ConversationRow, MessageRow } from "../src/messaging/messaging.repository.js";
import { notificationView } from "../src/notifications/notifications.service.js";
import type { NotificationRow } from "../src/notifications/notifications.repository.js";
import { pushMessageFor } from "../src/notifications/push-dispatcher.js";
import { maskToken } from "../src/notifications/push-provider.js";
import { jpeg } from "./media-fixtures.js";

// Règles pures de la messagerie et des notifications (Lot 3.J) ; parcours complets : test/integration.

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n", "latin1");
const ROW: ConversationRow = {
  id: "0b6f0f5e-1111-4222-8333-944455556666",
  company_id: "company",
  candidate_user_id: "candidate",
  job_offer_id: "1c7a1f6e-2222-4333-8444-a55566667777",
  job_title: "Offre test",
  company_name: "Entreprise test",
  first_name: "Alice",
  last_name: "Test",
  headline: "Titre test",
  application_id: "2d8b2a7f-3333-4444-8555-b66677778888",
  application_status: "SENT",
  invitation_id: null,
  invitation_status: null,
  opened_by: "CANDIDATE",
  archived: false,
  blocked_by_me: false,
  blocked_by_other: false,
  unread_count: 2,
  last_message: null,
  last_activity_at: new Date("2026-10-04T10:00:00.000Z"),
  created_at: new Date("2026-10-04T09:00:00.000Z"),
};

describe("relation et blocage (une seule règle d'envoi)", () => {
  it("candidature active : ouverte ; retirée : fermée ; sans candidature, invitation en cours seulement", () => {
    const base = { blockedByMe: false, blockedByOther: false, invitationStatus: null };
    expect(closedReason({ ...base, applicationStatus: "SHORTLISTED" })).toBeNull();
    expect(closedReason({ ...base, applicationStatus: "REJECTED" })).toBeNull();
    expect(closedReason({ ...base, applicationStatus: "WITHDRAWN" })).toBe("WITHDRAWN");
    expect(
      closedReason({ ...base, applicationStatus: null, invitationStatus: "PENDING" }),
    ).toBeNull();
    expect(
      closedReason({ ...base, applicationStatus: null, invitationStatus: "ACCEPTED" }),
    ).toBeNull();
    for (const status of ["DECLINED", "CANCELLED", "EXPIRED"] as const) {
      expect(closedReason({ ...base, applicationStatus: null, invitationStatus: status })).toBe(
        "INVITATION_CLOSED",
      );
    }
  });

  it("blocage prioritaire ; bloqué par l'autre : « indisponible », sans révéler le blocage", () => {
    const state = { applicationStatus: "SENT" as const, invitationStatus: null };
    expect(closedReason({ ...state, blockedByMe: true, blockedByOther: true })).toBe("BLOCKED");
    expect(closedReason({ ...state, blockedByMe: false, blockedByOther: true })).toBe(
      "UNAVAILABLE",
    );
  });
});

describe("vues renvoyées (aucun identifiant de compte)", () => {
  it("conversation vue par le candidat : l'entreprise ; par l'entreprise : le candidat, masqué après retrait", () => {
    const forCandidate = conversationView(ROW, { side: "CANDIDATE", userId: "candidate" });
    expect(forCandidate.counterpart).toEqual({
      side: "COMPANY",
      name: "Entreprise test",
      headline: null,
    });
    expect(conversationSchema.parse(forCandidate)).toEqual(forCandidate);
    const company = { side: "COMPANY" as const, userId: "recruiter", companyId: "company" };
    expect(conversationView(ROW, company).counterpart).toEqual({
      side: "CANDIDATE",
      name: "Alice Test",
      headline: "Titre test",
    });
    const withdrawn = conversationView({ ...ROW, application_status: "WITHDRAWN" }, company);
    expect(withdrawn).toMatchObject({
      canSend: false,
      closedReason: "WITHDRAWN",
      counterpart: { name: null, headline: null },
    });
    const json = JSON.stringify([forCandidate, withdrawn]);
    expect(json).not.toContain('candidate"');
    expect(json).not.toContain('company"');
  });

  it("message : partie auteur et « mien », message système sans auteur, pièce jointe sans clé de stockage", () => {
    const row: MessageRow = {
      id: "3e9c3b80-4444-4555-8666-c77788889999",
      kind: "ATTACHMENT",
      sender_side: "COMPANY",
      body: null,
      system_event: null,
      system_data: null,
      attachment_key: "candidate-media/3e9c3b80-4444-4555-8666-c77788889999",
      attachment_mime: "application/pdf",
      attachment_size_bytes: 1200,
      attachment_filename: "Contrat.pdf",
      created_at: new Date("2026-10-04T10:00:00.000Z"),
    };
    const view = messageView(row, "CANDIDATE");
    expect(view).toMatchObject({
      mine: false,
      senderSide: "COMPANY",
      attachment: { filename: "Contrat.pdf", mimeType: "application/pdf", sizeBytes: 1200 },
    });
    expect(JSON.stringify(view)).not.toContain("candidate-media/");
    expect(messageSchema.parse(view)).toEqual(view);
    const system = messageView(
      {
        ...row,
        kind: "SYSTEM",
        sender_side: null,
        attachment_key: null,
        attachment_mime: null,
        attachment_filename: null,
        attachment_size_bytes: null,
        system_event: "INVITATION_RESPONSE",
        system_data: { kind: "INTERVIEW", status: "ACCEPTED" },
      },
      "COMPANY",
    );
    expect(system).toMatchObject({
      mine: false,
      senderSide: null,
      attachment: null,
      system: {
        event: "INVITATION_RESPONSE",
        invitationKind: "INTERVIEW",
        invitationStatus: "ACCEPTED",
        status: null,
      },
    });
  });
});

describe("pièces jointes (contenu réel vérifié)", () => {
  it("PDF et image acceptés, type réel imposé, métadonnées JPEG retirées", () => {
    expect(
      checkAttachment({
        buffer: PDF,
        originalname: "Lettre.pdf",
        mimetype: "application/pdf",
        size: PDF.length,
      }),
    ).toMatchObject({
      mimeType: "application/pdf",
      filename: "Lettre.pdf",
    });
    const image = jpeg(200, 200);
    expect(
      checkAttachment({
        buffer: image,
        originalname: "IMG 1.JPG",
        mimetype: "image/jpeg",
        size: image.length,
      }),
    ).toMatchObject({
      mimeType: "image/jpeg",
      filename: "IMG 1.jpg",
    });
  });

  it("refus : vide (400), format (415), type trompeur (422), trop volumineux (413), absent (400)", () => {
    const status = (call: () => unknown) => {
      try {
        call();
        return null;
      } catch (error) {
        return (error as { getStatus: () => number }).getStatus();
      }
    };
    const file = (buffer: Buffer, mimetype = "application/pdf", originalname = "a.pdf") => ({
      buffer,
      originalname,
      mimetype,
      size: buffer.length,
    });
    expect(status(() => checkAttachment(undefined))).toBe(400);
    expect(status(() => checkAttachment(file(Buffer.alloc(0))))).toBe(400);
    expect(status(() => checkAttachment(file(Buffer.from("texte"), "text/plain", "a.txt")))).toBe(
      415,
    );
    expect(status(() => checkAttachment(file(PDF, "image/png", "a.png")))).toBe(422);
    expect(status(() => checkAttachment(file(Buffer.alloc(5 * 1024 * 1024 + 1, 0x25))))).toBe(413);
  });

  it("nom d'image : chemin, caractères de contrôle et extension trompeuse neutralisés", () => {
    expect(imageFilename("../../etc/photo.heic", "image/jpeg")).toBe("photo.jpg");
    expect(imageFilename("‮gpj.exe", "image/png")).toBe("gpj.exe.png");
    expect(imageFilename(undefined, "image/webp")).toBe("image.webp");
  });
});

describe("signalement : saisie", () => {
  it("catégorie « autre » : précisions obligatoires ; champ inconnu (identifiant forgé) refusé", () => {
    const base = { targetType: "MESSAGE", targetId: "3e9c3b80-4444-4555-8666-c77788889999" };
    expect(reportInputSchema.safeParse({ ...base, category: "SPAM" }).success).toBe(true);
    expect(reportInputSchema.safeParse({ ...base, category: "OTHER" }).success).toBe(false);
    expect(
      reportInputSchema.safeParse({ ...base, category: "OTHER", description: "Précision." })
        .success,
    ).toBe(true);
    expect(
      reportInputSchema.safeParse({ ...base, category: "SPAM", reporterUserId: "x" }).success,
    ).toBe(false);
  });
});

describe("notifications et push", () => {
  const row: NotificationRow = {
    id: "n1",
    type: "APPLICATION_WITHDRAWN",
    data: {},
    read_at: null,
    notified_at: new Date("2026-10-04T10:00:00.000Z"),
    conversation_id: null,
    application_id: "a1",
    invitation_id: null,
    video_cv_id: null,
    report_id: null,
    speed_meeting_id: null,
    speed_meeting: null,
    job_offer_id: null,
    job_title: "Offre test",
    company_name: "Entreprise test",
    candidate_name: "Alice Test",
    application_status: "WITHDRAWN",
  };

  it("vue selon le rôle : entreprise pour le candidat ; candidat pour l'entreprise, masqué après retrait", () => {
    expect(notificationView(row, "RECRUITER")).toMatchObject({
      candidateName: null,
      companyName: null,
    });
    expect(
      notificationView(
        { ...row, application_status: "SENT", type: "APPLICATION_RECEIVED" },
        "RECRUITER",
      ),
    ).toMatchObject({
      candidateName: "Alice Test",
    });
    expect(
      notificationView(
        { ...row, type: "APPLICATION_STATUS", data: { status: "SHORTLISTED" } },
        "CANDIDATE",
      ),
    ).toMatchObject({
      companyName: "Entreprise test",
      candidateName: null,
      status: "SHORTLISTED",
    });
  });

  it("push : nouveau message et invitation à un entretien seulement ; texte sans donnée personnelle ; jeton masqué", () => {
    const pending = {
      id: "n1",
      user_id: "u",
      data: {},
      conversation_id: "c1",
      invitation_id: null,
      speed_meeting_id: null,
      push_attempts: 0,
      push_allowed: true,
    };
    expect(pushMessageFor({ ...pending, type: "MESSAGE" })).toEqual({
      title: "Nouveau message",
      body: "Vous avez reçu un nouveau message sur Choof CV.",
      data: { notificationId: "n1", type: "MESSAGE", conversationId: "c1" },
    });
    expect(
      pushMessageFor({
        ...pending,
        type: "INVITATION",
        data: { kind: "INTERVIEW" },
        invitation_id: "i1",
      })?.title,
    ).toBe("Invitation à un entretien");
    expect(pushMessageFor({ ...pending, type: "INVITATION", data: { kind: "APPLY" } })).toBeNull();
    expect(pushMessageFor({ ...pending, type: "APPLICATION_STATUS" })).toBeNull();
    expect(maskToken("apns-token-abcdef123456")).toBe("…123456");
  });
});
