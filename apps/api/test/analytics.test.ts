import { describe, expect, it, vi } from "vitest";
import { firstValueFrom, of, throwError } from "rxjs";
import type { ExecutionContext } from "@nestjs/common";
import type { PinoLogger } from "nestjs-pino";
import { AnalyticsInterceptor, operationEvent } from "../src/analytics/analytics.interceptor.js";
import request from "supertest";
import { AuthService } from "../src/auth/auth.service.js";
import { createTestApp, LogCapture } from "./helpers.js";
describe("product operation instrumentation", () => {
  it("real HTTP verification route emits one pseudonymous event without credentials or personal contact data", async () => {
    const logs = new LogCapture();
    const grant = {
      user: {
        id: "00000000-0000-4000-8000-000000000001",
        role: "CANDIDATE",
        email: "private@example.com",
        phone: null,
        createdAt: new Date().toISOString(),
      },
      session: { token: "private-session-token", expiresAt: new Date().toISOString() },
    };
    const app = await createTestApp({
      databaseUp: true,
      logs,
      overrides: [{ token: AuthService, value: { verify: () => Promise.resolve(grant) } }],
    });
    try {
      await request(app.getHttpServer())
        .post("/v1/auth/verify")
        .send({ identifier: "private@example.com", code: "123456" })
        .expect(200);
      const events = logs.entries.filter((entry) => entry["analytics"] !== undefined);
      expect(events).toHaveLength(1);
      expect(events[0]?.["analytics"]).toMatchObject({
        action: "registration_verified",
        outcome: "success",
        actor: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(logs.text).not.toContain(grant.user.id);
      expect(logs.text).not.toContain(grant.user.email);
      expect(logs.text).not.toContain(grant.session.token);
      await request(app.getHttpServer())
        .post("/v1/auth/verify")
        .send({ identifier: "private@example.com", code: "invalid" })
        .expect(400);
      expect(logs.entries.filter((entry) => entry["analytics"] !== undefined)).toHaveLength(1);
    } finally {
      await app.close();
    }
  });
  it("pseudonymizes within a process and records only a fixed context", () => {
    const key = Buffer.alloc(32, 1);
    const event = operationEvent(
      "CandidateApplicationsController.apply",
      "success",
      "private-user-id",
      key,
    );
    if (!event) throw new Error("operation event missing");
    expect(event).toMatchObject({
      action: "application_submission",
      version: 1,
      outcome: "success",
      actorScope: "api-process",
    });
    expect(event.actor).toMatch(/^[a-f0-9]{64}$/);
    expect(event.actor).toBe(
      operationEvent("CandidateApplicationsController.apply", "success", "private-user-id", key)
        ?.actor,
    );
    expect(event.actor).not.toBe(
      operationEvent(
        "CandidateApplicationsController.apply",
        "success",
        "private-user-id",
        Buffer.alloc(32, 2),
      )?.actor,
    );
    expect(JSON.stringify(event)).not.toContain("private-user-id");
    expect(operationEvent("Unknown.secret", "success", "x", key)).toBeNull();
    expect(operationEvent("CandidateApplicationsController.apply", "failure", "x", key)).toBeNull();
    expect(operationEvent("CandidateVideoController.create", "failure", "x", key)?.outcome).toBe(
      "failure",
    );
  });
  it("captures verified registration success, video failure and survives a failing telemetry sink", async () => {
    const info = vi.fn();
    const interceptor = new AnalyticsInterceptor({ info } as unknown as PinoLogger);
    const context = (controller: string, handler: string) =>
      ({
        getClass: () => ({ name: controller }),
        getHandler: () => ({ name: handler }),
        switchToHttp: () => ({ getRequest: () => ({ params: {}, auth: undefined }) }),
      }) as unknown as ExecutionContext;
    const response = {
      user: { id: "test-user", email: "private@example.com" },
      session: { token: "private-token" },
    };
    expect(
      await firstValueFrom(
        interceptor.intercept(context("AuthController", "verify"), { handle: () => of(response) }),
      ),
    ).toBe(response);
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        analytics: expect.objectContaining({
          action: "registration_verified",
          actor: expect.any(String),
        }),
      }),
      "product_operation",
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain("private@example.com");
    expect(JSON.stringify(info.mock.calls)).not.toContain("private-token");
    await expect(
      firstValueFrom(
        interceptor.intercept(context("CandidateVideoController", "create"), {
          handle: () => throwError(() => new Error("private error")),
        }),
      ),
    ).rejects.toThrow("private error");
    expect(info.mock.calls.at(-1)?.[0]).toMatchObject({
      analytics: { action: "video_upload", outcome: "failure" },
    });
    info.mockImplementation(() => {
      throw new Error("sink unavailable");
    });
    expect(
      await firstValueFrom(
        interceptor.intercept(context("AuthController", "verify"), { handle: () => of(response) }),
      ),
    ).toBe(response);
  });
});
