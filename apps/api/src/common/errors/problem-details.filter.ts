import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { pathOnly } from "../http/path.js";
import { reportError } from "./error-reporter.js";
import { buildProblem, codeForStatus, ErrorCode, PROBLEM_CONTENT_TYPE } from "./problem-details.js";
import { ProblemException } from "./problem.exception.js";

interface Classified {
  status: number;
  code: ErrorCode;
  extensions: Readonly<Record<string, unknown>>;
}

/** Erreurs de l'analyse du corps (body-parser) : `status` 4xx et `type` connu. */
function isClientHttpError(value: unknown): value is { status: number } {
  if (typeof value !== "object" || value === null || !("status" in value)) {
    return false;
  }
  const { status } = value;
  return typeof status === "number" && status >= 400 && status < 500;
}

/** Associe toute exception à un statut et à un code stable ; l'inconnu devient 500. */
export function classify(exception: unknown): Classified {
  if (exception instanceof ProblemException) {
    return {
      status: exception.getStatus(),
      code: exception.code,
      extensions: exception.extensions,
    };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return { status, code: codeForStatus(status), extensions: {} };
  }
  if (isClientHttpError(exception)) {
    return { status: exception.status, code: codeForStatus(exception.status), extensions: {} };
  }
  return { status: 500, code: ErrorCode.INTERNAL_ERROR, extensions: {} };
}

/** Filtre global : toutes les erreurs HTTP sortent en `application/problem+json` (RFC 9457). */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: unknown }>();
    const response = http.getResponse<Response>();
    const { status, code, extensions } = classify(exception);

    const requestId = typeof request.id === "string" ? request.id : undefined;
    const instance = pathOnly(request.originalUrl ?? request.url);
    if (status >= 500 && !(exception instanceof ProblemException)) {
      // Contexte technique uniquement (ni corps de requête, ni en-têtes, ni paramètres), masqué au signalement.
      reportError(exception, {
        source: "http",
        method: request.method,
        path: instance,
        status,
        errorCode: code,
        requestId,
      });
    }
    if (response.headersSent) {
      return;
    }
    const body = buildProblem(status, code, {
      instance,
      requestId,
      extensions,
    });
    response.status(status).type(PROBLEM_CONTENT_TYPE).json(body);
  }
}
