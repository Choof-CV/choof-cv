import { Controller, Get, HttpStatus, Inject, VERSION_NEUTRAL } from "@nestjs/common";
import { ApiOkResponse, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ErrorCode, PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import { PostgresHealthIndicator } from "./postgres-health.indicator.js";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  checks: z.object({ database: z.literal("up") }),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** Santé du service, hors versionnement (`/health`, jamais `/v1/health`). */
@ApiTags("health")
@Controller({ path: "health", version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    @Inject(PostgresHealthIndicator) private readonly postgres: PostgresHealthIndicator,
  ) {}

  @Get()
  @ApiOkResponse({
    description: "Service et base disponibles",
    schema: zodToOpenApi(healthResponseSchema),
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: "Base indisponible (code SERVICE_UNAVAILABLE, extension checks)",
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  })
  async check(): Promise<HealthResponse> {
    if (!(await this.postgres.isUp())) {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        checks: { database: "down" },
      });
    }
    return { status: "ok", checks: { database: "up" } };
  }
}
