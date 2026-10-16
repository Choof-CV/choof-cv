import { Body, Controller, Headers, HttpCode, HttpStatus, Inject, Ip, Post } from "@nestjs/common";
import { ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import { AnalyticsStore, clientInfo } from "./analytics.store.js";

/** Signalement d'erreur de l'application mobile : texte borné, contexte technique plat (déjà masqué). */
export const clientErrorSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  message: z.string().max(2000),
  context: z
    .record(z.string().max(64), z.union([z.string().max(500), z.number(), z.boolean(), z.null()]))
    .refine((value) => Object.keys(value).length <= 20, { message: "too_many_keys" })
    .default({}),
});

/** Fenêtre glissante d'une minute : par appareil (adresse) et pour l'ensemble du processus. */
export class TelemetryLimiter {
  private readonly hits = new Map<string, number[]>();
  private all: number[] = [];

  constructor(
    private readonly perClient = 10,
    private readonly perProcess = 300,
    private readonly now: () => number = Date.now,
  ) {}

  allow(client: string): boolean {
    const since = this.now() - 60_000;
    this.all = this.all.filter((time) => time > since);
    const mine = (this.hits.get(client) ?? []).filter((time) => time > since);
    if (mine.length >= this.perClient || this.all.length >= this.perProcess) {
      this.hits.set(client, mine);
      return false;
    }
    mine.push(this.now());
    this.all.push(this.now());
    this.hits.set(client, mine);
    if (this.hits.size > 10_000) this.hits.clear();
    return true;
  }
}

/**
 * Erreurs de l'application mobile (CDC §12.1 « erreurs », §14 « Technique : erreurs, crashs ») : enregistrées
 * dans la base de l'API, masquées à nouveau, sans fournisseur externe (O-019). Ouvert sans session (une erreur
 * peut survenir avant la connexion) ; limité en taille et en débit ; l'adresse n'est jamais enregistrée.
 */
@ApiTags("telemetry")
@Controller("telemetry")
export class TelemetryController {
  private readonly limiter = new TelemetryLimiter();

  constructor(@Inject(AnalyticsStore) private readonly store: AnalyticsStore) {}

  @Post("errors")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBody({ schema: zodToOpenApi(clientErrorSchema) })
  @ApiResponse({ status: HttpStatus.ACCEPTED, description: "Signalement enregistré" })
  @ApiResponse({ status: HttpStatus.TOO_MANY_REQUESTS, description: "Trop de signalements" })
  report(
    @Body(new ZodValidationPipe(clientErrorSchema)) body: z.output<typeof clientErrorSchema>,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Ip() ip: string,
  ): void {
    if (!this.limiter.allow(ip)) {
      throw new ProblemException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.TOO_MANY_REQUESTS);
    }
    this.store.recordClientError(body, clientInfo(headers));
  }
}
