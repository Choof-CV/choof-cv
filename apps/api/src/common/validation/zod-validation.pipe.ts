import { HttpStatus, type PipeTransform } from "@nestjs/common";
import type { z } from "zod";
import { ErrorCode, type ValidationIssue } from "../errors/problem-details.js";
import { ProblemException } from "../errors/problem.exception.js";

/** Chemin et code de chaque erreur Zod ; la valeur reçue n'est jamais recopiée. */
export function toValidationIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    code: issue.code,
  }));
}

/**
 * Validation centralisée des entrées par un schéma Zod, réutilisable sur tout paramètre :
 * `@Body(new ZodValidationPipe(schema))`. Échec : 400 `VALIDATION_FAILED` (RFC 9457).
 */
export class ZodValidationPipe<TSchema extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<TSchema>
> {
  constructor(private readonly schema: TSchema) {}

  transform(value: unknown): z.output<TSchema> {
    const result = this.schema.safeParse(value);
    if (result.success) {
      return result.data;
    }
    throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
      errors: toValidationIssues(result.error),
    });
  }
}
