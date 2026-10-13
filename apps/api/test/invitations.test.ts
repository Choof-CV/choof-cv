import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  answerInputSchema,
  applyInvitationInputSchema,
  canCancel,
  candidateActions,
  candidateInvitationsQuerySchema,
  canTransition,
  infoRequestInputSchema,
  interviewInvitationInputSchema,
  interviewScheduleIssue,
  INVITATION_KINDS,
  INVITATION_STATUSES,
  recruiterInvitationsQuerySchema,
} from "../src/invitations/invitations.schemas.js";
import { createTestApp } from "./helpers.js";

const ID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";
const FUTURE = "2030-06-01T10:00:00+01:00";

describe("invitations : corps et paramètres stricts (identifiants forgés refusés)", () => {
  it("postuler : CV vidéo du fil, offre et mot facultatif ; aucun identifiant de compte", () => {
    expect(
      applyInvitationInputSchema.parse({ videoCvId: ID, jobOfferId: ID, message: "  Bonjour  " }),
    ).toEqual({ videoCvId: ID, jobOfferId: ID, message: "Bonjour" });
    for (const body of [
      {},
      { jobOfferId: ID },
      { videoCvId: ID },
      { videoCvId: ID, jobOfferId: "pas-un-uuid" },
      { videoCvId: ID, jobOfferId: ID, candidateId: ID },
      { videoCvId: ID, jobOfferId: ID, companyId: ID },
      { videoCvId: ID, jobOfferId: ID, recruiterId: ID },
      { videoCvId: ID, jobOfferId: ID, userId: ID },
      { videoCvId: ID, jobOfferId: ID, status: "ACCEPTED" },
      { videoCvId: ID, jobOfferId: ID, message: "" },
      { videoCvId: ID, jobOfferId: ID, message: "x".repeat(1001) },
      { videoCvId: ID, jobOfferId: ID, message: "a\u0000b" },
    ]) {
      expect(applyInvitationInputSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("entretien : présentiel (lieu obligatoire) ou téléphone ; jamais vidéo (A2)", () => {
    expect(
      interviewInvitationInputSchema.parse({
        mode: "ON_SITE",
        scheduledAt: FUTURE,
        details: "Agence centre",
      }),
    ).toEqual({ mode: "ON_SITE", scheduledAt: FUTURE, details: "Agence centre" });
    expect(interviewInvitationInputSchema.parse({ mode: "PHONE", scheduledAt: FUTURE })).toEqual({
      mode: "PHONE",
      scheduledAt: FUTURE,
    });
    const onSite = interviewInvitationInputSchema.safeParse({
      mode: "ON_SITE",
      scheduledAt: FUTURE,
    });
    expect(onSite.success).toBe(false);
    expect(onSite.error?.issues.map((issue) => issue.path.join("."))).toEqual(["details"]);
    for (const body of [
      { mode: "VIDEO_IN_APP", scheduledAt: FUTURE },
      { mode: "PHONE", scheduledAt: "2030-06-01" },
      { mode: "PHONE", scheduledAt: "2030-06-01T10:00:00" },
      { mode: "PHONE", scheduledAt: FUTURE, details: "a\nb" },
      { mode: "PHONE", scheduledAt: FUTURE, details: "x".repeat(201) },
      { mode: "PHONE", scheduledAt: FUTURE, candidateId: ID },
      { mode: "PHONE", scheduledAt: FUTURE, applicationId: ID },
      { mode: "PHONE", scheduledAt: FUTURE, attachments: [] },
    ]) {
      expect(interviewInvitationInputSchema.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
    }
  });

  it("demande d'information et réponse : texte seul, sans pièce jointe ni identifiant", () => {
    expect(infoRequestInputSchema.parse({ question: " Disponible en mars ? " })).toEqual({
      question: "Disponible en mars ?",
    });
    expect(answerInputSchema.parse({ answer: "Oui" })).toEqual({ answer: "Oui" });
    for (const body of [
      {},
      { question: "" },
      { question: "x".repeat(1001) },
      { question: "Q", attachment: "f.pdf" },
      { question: "Q", userId: ID },
    ]) {
      expect(infoRequestInputSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
    for (const body of [
      { answer: "" },
      { answer: "x".repeat(2001) },
      { answer: "R", userId: ID },
    ]) {
      expect(answerInputSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("listes : filtres connus seulement", () => {
    expect(
      recruiterInvitationsQuerySchema.parse({ kind: "APPLY", status: "PENDING", limit: "5" }),
    ).toEqual({ kind: "APPLY", status: "PENDING", limit: 5 });
    expect(candidateInvitationsQuerySchema.parse({})).toEqual({ limit: 20 });
    for (const query of [
      { companyId: ID },
      { recruiterId: ID },
      { candidateId: ID },
      { kind: "LIVE_EVENT" },
      { status: "ANSWERED" },
      { cursor: "!" },
    ]) {
      expect(recruiterInvitationsQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(
        false,
      );
    }
    for (const query of [{ userId: ID }, { kind: "APPLY" }, { limit: "51" }]) {
      expect(candidateInvitationsQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(
        false,
      );
    }
  });
});

describe("invitations : statuts, transitions et expiration", () => {
  it("seule une invitation en attente change de statut ; les autres statuts sont définitifs", () => {
    for (const kind of INVITATION_KINDS) {
      for (const from of INVITATION_STATUSES) {
        for (const to of INVITATION_STATUSES) {
          const expected =
            from === "PENDING" &&
            to !== "PENDING" &&
            !(kind === "INFO_REQUEST" && to === "DECLINED");
          expect(canTransition(kind, from, to), `${kind} ${from}→${to}`).toBe(expected);
        }
      }
    }
  });

  it("actions du candidat : accepter ou refuser (postuler, entretien), répondre (information)", () => {
    expect(candidateActions("APPLY", "PENDING")).toEqual({
      canAccept: true,
      canDecline: true,
      canAnswer: false,
    });
    expect(candidateActions("INTERVIEW", "PENDING")).toEqual({
      canAccept: true,
      canDecline: true,
      canAnswer: false,
    });
    expect(candidateActions("INFO_REQUEST", "PENDING")).toEqual({
      canAccept: false,
      canDecline: false,
      canAnswer: true,
    });
    for (const kind of INVITATION_KINDS) {
      for (const status of INVITATION_STATUSES.filter((item) => item !== "PENDING")) {
        expect(candidateActions(kind, status)).toEqual({
          canAccept: false,
          canDecline: false,
          canAnswer: false,
        });
      }
    }
    expect(INVITATION_STATUSES.filter(canCancel)).toEqual(["PENDING"]);
  });

  it("date d'entretien : future et à moins d'un an (déterministe)", () => {
    const now = new Date("2026-10-01T10:00:00Z");
    expect(interviewScheduleIssue(new Date("2026-10-01T10:00:00Z"), now)).toBe("past");
    expect(interviewScheduleIssue(new Date("2026-09-30T10:00:00Z"), now)).toBe("past");
    expect(interviewScheduleIssue(new Date("2026-10-01T10:00:01Z"), now)).toBeNull();
    expect(interviewScheduleIssue(new Date("2027-10-01T10:00:00Z"), now)).toBeNull();
    expect(interviewScheduleIssue(new Date("2027-10-01T10:00:01Z"), now)).toBe("too_far");
  });
});

describe("OpenAPI et accès : routes des invitations", () => {
  const ROUTES = [
    "GET /v1/candidate/invitations",
    "GET /v1/candidate/invitations/{id}",
    "GET /v1/candidate/invitations/{id}/live",
    "GET /v1/recruiter/invitations",
    "GET /v1/recruiter/invitations/{id}",
    "GET /v1/recruiter/invitations/{id}/live",
    "POST /v1/candidate/invitations/{id}/accept",
    "POST /v1/candidate/invitations/{id}/answer",
    "POST /v1/candidate/invitations/{id}/decline",
    "POST /v1/recruiter/applications/{applicationId}/info-requests",
    "POST /v1/recruiter/applications/{applicationId}/interview-invitations",
    "POST /v1/recruiter/invitations",
    "POST /v1/recruiter/invitations/{id}/cancel",
  ];

  it("publiées, protégées (Bearer, 401, 403, 429 à l'envoi), sans identifiant de compte en paramètre", async () => {
    const app = await createTestApp({ databaseUp: true });
    try {
      const document = (await request(app.getHttpServer()).get("/openapi.json").expect(200))
        .body as {
        paths: Record<
          string,
          Record<
            string,
            {
              responses: Record<string, unknown>;
              parameters?: { name: string }[];
              security?: unknown[];
            }
          >
        >;
      };
      const routes = Object.entries(document.paths)
        // Routes du Lot 3.I seulement (les invitations aux Speed Meetings, Lot 9, ont leurs propres tests).
        .filter(
          ([path]) =>
            /invitations|info-requests/.test(path) &&
            !path.includes("/speed-meetings/") &&
            // Invitations de collègues (équipe de l'entreprise, §7.2) : testées avec l'équipe.
            !path.includes("/team/"),
        )
        .flatMap(([path, operations]) =>
          Object.entries(operations).map(([method, operation]) => {
            expect("401" in operation.responses && "403" in operation.responses, path).toBe(true);
            expect(operation.security?.length, path).toBeGreaterThan(0);
            if (
              method === "post" &&
              path.startsWith("/v1/recruiter/") &&
              !path.endsWith("cancel")
            ) {
              expect("429" in operation.responses, path).toBe(true);
            }
            for (const parameter of operation.parameters ?? []) {
              expect(parameter.name, path).not.toMatch(
                /^(candidate|company|recruiter|user|owner)_?id$/i,
              );
            }
            return `${method.toUpperCase()} ${path}`;
          }),
        )
        .sort();
      expect(routes).toEqual(ROUTES);
    } finally {
      await app.close();
    }
  });

  it("sans session : 401 sur chaque route", async () => {
    const app = await createTestApp({ databaseUp: true });
    try {
      for (const route of ROUTES) {
        const [method, path] = route.split(" ") as [string, string];
        const url = path.replace("{id}", ID).replace("{applicationId}", ID);
        const call =
          method === "GET"
            ? request(app.getHttpServer()).get(url)
            : request(app.getHttpServer()).post(url);
        await call.expect(401);
      }
    } finally {
      await app.close();
    }
  });
});
