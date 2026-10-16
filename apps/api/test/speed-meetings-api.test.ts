import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers.js";

describe("Speed Meeting demo HTTP contract", () => {
  let app: NestExpressApplication, recruiterToken: string, candidateToken: string;
  beforeAll(async () => {
    app = await createTestApp({ databaseUp: true, speedMeetingDemo: { dataFile: null } });
    recruiterToken = (
      await request(app.getHttpServer())
        .post("/v1/speed-meetings/session")
        .send({ accountId: "recruiter" })
        .expect(200)
    ).body.token;
    candidateToken = (
      await request(app.getHttpServer())
        .post("/v1/speed-meetings/session")
        .send({ accountId: "amina" })
        .expect(200)
    ).body.token;
  });
  afterAll(async () => {
    await app.close();
  });
  it("serves the page and same-origin assets with security headers", async () => {
    const page = await request(app.getHttpServer()).get("/speed-meeting-demo").expect(200);
    expect(page.text).toContain("create-form");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(page.headers["cache-control"]).toBe("no-store");
    await request(app.getHttpServer()).get("/speed-meeting-demo/app.js").expect(200);
    await request(app.getHttpServer()).get("/speed-meeting-demo/style.css").expect(200);
  });
  it("requires a session for business routes and validates login input", async () => {
    const denied = await request(app.getHttpServer()).get("/v1/speed-meetings").expect(401);
    expect(denied.body.code).toBe("UNAUTHORIZED");
    await request(app.getHttpServer())
      .post("/v1/speed-meetings/session")
      .send({ accountId: "admin" })
      .expect(400);
  });
  it("completes create → register → waiting room → interview → decision", async () => {
    const meetingInput = {
      title: "Commercial test",
      company: "CHOOF test",
      city: "Casablanca",
      mode: "remote",
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 3600000).toISOString(),
      durationMinutes: 5,
      capacity: 1,
      urgent: true,
      access: "public",
    };
    const created = await request(app.getHttpServer())
      .post("/v1/speed-meetings")
      .auth(recruiterToken, { type: "bearer" })
      .send(meetingInput)
      .expect(201);
    const id = created.body.id;
    await request(app.getHttpServer())
      .post("/v1/speed-meetings")
      .auth(candidateToken, { type: "bearer" })
      .send(meetingInput)
      .expect(403);
    const registered = await request(app.getHttpServer())
      .post(`/v1/speed-meetings/${id}/register`)
      .auth(candidateToken, { type: "bearer" })
      .expect(201);
    const registrationId = registered.body.registrations[0].id;
    await request(app.getHttpServer())
      .post(`/v1/speed-meetings/${id}/status`)
      .auth(recruiterToken, { type: "bearer" })
      .send({ status: "open" })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/v1/speed-meetings/${id}/check-in`)
      .auth(candidateToken, { type: "bearer" })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/v1/speed-meetings/${id}/registrations/${registrationId}/call`)
      .auth(recruiterToken, { type: "bearer" })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/v1/speed-meetings/${id}/rooms/${registrationId}/signals`)
      .auth(recruiterToken, { type: "bearer" })
      .send({ kind: "offer", payload: { type: "offer", sdp: "test-offer" } })
      .expect(200);
    const signals = await request(app.getHttpServer())
      .get(`/v1/speed-meetings/${id}/rooms/${registrationId}/signals?after=0`)
      .auth(candidateToken, { type: "bearer" })
      .expect(200);
    expect(signals.body.signals[0].payload.sdp).toBe("test-offer");
    await request(app.getHttpServer())
      .get(`/v1/speed-meetings/${id}/rooms/${registrationId}/signals?after=-1`)
      .auth(candidateToken, { type: "bearer" })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/v1/speed-meetings/${id}/registrations/${registrationId}/finish`)
      .auth(recruiterToken, { type: "bearer" })
      .send({ decision: "shortlisted", note: "private" })
      .expect(200);
    const candidateList = await request(app.getHttpServer())
      .get("/v1/speed-meetings")
      .auth(candidateToken, { type: "bearer" })
      .expect(200);
    expect(
      candidateList.body.find((item: { id: string }) => item.id === id).registrations[0],
    ).toMatchObject({ status: "completed", decision: "shortlisted", note: "" });
  });
  it("keeps demo endpoints absent from the normal API", async () => {
    const normal = await createTestApp({ databaseUp: true });
    try {
      await request(normal.getHttpServer()).get("/v1/speed-meetings/accounts").expect(404);
      await request(normal.getHttpServer()).get("/speed-meeting-demo").expect(404);
    } finally {
      await normal.close();
    }
  });
});
