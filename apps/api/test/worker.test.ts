import { APP_CONFIG, loadApiConfig } from "../src/config/app-config.js";
import { CandidateVideoService } from "../src/candidate-profile/candidate-video.service.js";
import { CandidateVideoRepository } from "../src/candidate-profile/candidate-video.repository.js";
import { VIDEO_PROCESSOR } from "../src/media/video-processor.js";
import { PushDispatcher } from "../src/notifications/push-dispatcher.js";
import { SpeedMeetingReminders } from "../src/speed-meetings/speed-meeting-reminders.js";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { describe, expect, it, vi } from "vitest";
import { WorkerLifecycleService } from "../src/worker/worker-lifecycle.service.js";
import { WorkerModule } from "../src/worker/worker.module.js";
import { LogCapture, createTestApp, testConfig } from "./helpers.js";

describe("worker", () => {
  it("démarre sans serveur HTTP ni base, journalise en JSON puis s'arrête proprement", async () => {
    const logs = new LogCapture();
    const app = await NestFactory.createApplicationContext(
      WorkerModule.register({ nodeEnv: "test", logLevel: "info" }, logs),
      { bufferLogs: true },
    );
    app.useLogger(app.get(Logger));
    await app.init();

    const lifecycle = app.get(WorkerLifecycleService);
    expect(lifecycle.running).toBe(true);
    expect(
      logs.entries.some(
        (e) => e["service"] === "choofcv-worker" && String(e["msg"]).includes("worker ready"),
      ),
    ).toBe(true);

    await app.close();
    expect(lifecycle.running).toBe(false);
  });
});

it("dedicated worker loads the real job services without exposing HTTP", async () => {
  const logs = new LogCapture();
  const app = await NestFactory.createApplicationContext(
    WorkerModule.register(testConfig({ backgroundJobsEnabled: false }), logs),
    { bufferLogs: true },
  );
  app.useLogger(app.get(Logger));
  try {
    expect(app.get(CandidateVideoService)).toBeInstanceOf(CandidateVideoService);
    expect(app.get(PushDispatcher)).toBeInstanceOf(PushDispatcher);
    expect(app.get(SpeedMeetingReminders)).toBeInstanceOf(SpeedMeetingReminders);
    expect(app.get<{ backgroundJobsEnabled: boolean }>(APP_CONFIG).backgroundJobsEnabled).toBe(
      true,
    );
    expect("getHttpServer" in app).toBe(false);
  } finally {
    await app.close();
  }
});
it("API with background jobs disabled never schedules or sweeps video processing", async () => {
  const process = vi.fn();
  const app = await createTestApp({
    config: testConfig({ backgroundJobsEnabled: false }),
    databaseUp: true,
    overrides: [{ token: VIDEO_PROCESSOR, value: { process } }],
  });
  try {
    const repo = app.get(CandidateVideoRepository),
      service = app.get(CandidateVideoService);
    const claim = vi.spyOn(repo, "forProcessing"),
      pending = vi.spyOn(repo, "pendingProcessing");
    service.onApplicationBootstrap();
    service.schedule("00000000-0000-4000-8000-000000000001");
    expect(claim).not.toHaveBeenCalled();
    expect(pending).not.toHaveBeenCalled();
    expect(process).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});
it("background jobs flag is explicit and rejects ambiguous values", () => {
  const env = { DATABASE_PASSWORD_FILE: "/test/secret" };
  const secret = () => "test-secret";
  expect(loadApiConfig(env, secret).backgroundJobsEnabled).toBeUndefined();
  expect(
    loadApiConfig({ ...env, BACKGROUND_JOBS_ENABLED: "false" }, secret).backgroundJobsEnabled,
  ).toBe(false);
  expect(
    loadApiConfig({ ...env, BACKGROUND_JOBS_ENABLED: "true" }, secret).backgroundJobsEnabled,
  ).toBe(true);
  expect(() => loadApiConfig({ ...env, BACKGROUND_JOBS_ENABLED: "yes" }, secret)).toThrow(
    /BACKGROUND_JOBS_ENABLED/,
  );
});
