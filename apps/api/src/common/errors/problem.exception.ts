import { HttpException, type HttpStatus } from "@nestjs/common";
import type { ErrorCode } from "./problem-details.js";

/** Erreur applicative portant un code stable et des extensions RFC 9457 sans donnée personnelle. */
export class ProblemException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: ErrorCode,
    readonly extensions: Readonly<Record<string, unknown>> = {},
  ) {
    super(code, status);
  }
}
