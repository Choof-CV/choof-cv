import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { describe, expect, it } from "vitest";
import { WorkerLifecycleService } from "../src/worker/worker-lifecycle.service.js";
import { WorkerModule } from "../src/worker/worker.module.js";
import { LogCapture } from "./helpers.js";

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
