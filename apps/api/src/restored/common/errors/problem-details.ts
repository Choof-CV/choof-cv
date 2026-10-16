import { STATUS_CODES } from "node:http";
import { z } from "zod";

/** Type de média des erreurs HTTP (RFC 9457). */
export const PROBLEM_CONTENT_TYPE = "application/problem+json";

/**
 * Codes d'erreur stables et indépendants de la langue (D-021) : les clients les traduisent.
 * Ajouter un code est compatible ; en renommer ou en supprimer un est une rupture de contrat.
 */
export const ErrorCode = {
  BAD_REQUEST: "BAD_REQUEST",
  VALIDATION_FAILED: "VALIDATION_FAILED",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  METHOD_NOT_ALLOWED: "METHOD_NOT_ALLOWED",
  CONFLICT: "CONFLICT",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  UNSUPPORTED_MEDIA_TYPE: "UNSUPPORTED_MEDIA_TYPE",
  UNPROCESSABLE_CONTENT: "UNPROCESSABLE_CONTENT",
  TOO_MANY_REQUESTS: "TOO_MANY_REQUESTS",
  HTTP_ERROR: "HTTP_ERROR",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  // Authentification (LOT 09).
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  IDENTIFIER_ALREADY_REGISTERED: "IDENTIFIER_ALREADY_REGISTERED",
  ACCOUNT_NOT_VERIFIED: "ACCOUNT_NOT_VERIFIED",
  VERIFICATION_CODE_INVALID: "VERIFICATION_CODE_INVALID",
  VERIFICATION_CODE_EXPIRED: "VERIFICATION_CODE_EXPIRED",
  VERIFICATION_DELIVERY_UNAVAILABLE: "VERIFICATION_DELIVERY_UNAVAILABLE",
  // Administration (Lot 3.K).
  ACCOUNT_SUSPENDED: "ACCOUNT_SUSPENDED",
  // Lot 10 : suppression du compte demandée (§11, §15) ; aucune connexion possible.
  ACCOUNT_DELETION_PENDING: "ACCOUNT_DELETION_PENDING",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  400: ErrorCode.BAD_REQUEST,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  405: ErrorCode.METHOD_NOT_ALLOWED,
  409: ErrorCode.CONFLICT,
  413: ErrorCode.PAYLOAD_TOO_LARGE,
  415: ErrorCode.UNSUPPORTED_MEDIA_TYPE,
  422: ErrorCode.UNPROCESSABLE_CONTENT,
  429: ErrorCode.TOO_MANY_REQUESTS,
  500: ErrorCode.INTERNAL_ERROR,
  503: ErrorCode.SERVICE_UNAVAILABLE,
};

/** Code stable associé à un statut HTTP qui n'a pas de code plus précis. */
export function codeForStatus(status: number): ErrorCode {
  return (
    CODE_BY_STATUS[status] ?? (status >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.HTTP_ERROR)
  );
}

/** Identifiant de type RFC 9457 : URN stable, sans dépendance à un domaine. */
export function problemType(code: ErrorCode): string {
  return `urn:choofcv:problem:${code.toLowerCase().replaceAll("_", "-")}`;
}

/** Erreur de validation : chemin du champ et code Zod, jamais la valeur reçue. */
export const validationIssueSchema = z.object({ path: z.string(), code: z.string() });
export type ValidationIssue = z.infer<typeof validationIssueSchema>;

/** Contrat publié dans l'OpenAPI (composant `ProblemDetails`). */
export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.enum(Object.values(ErrorCode) as [ErrorCode, ...ErrorCode[]]),
  instance: z.string().optional(),
  requestId: z.string().optional(),
  errors: z.array(validationIssueSchema).optional(),
});

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  instance?: string;
  requestId?: string;
  errors?: ValidationIssue[];
  [extension: string]: unknown;
}

export interface ProblemContext {
  instance?: string;
  requestId?: string;
  extensions?: Readonly<Record<string, unknown>>;
}

/**
 * Construit un « problem details » RFC 9457. `title` est la phrase de statut HTTP standard
 * (texte de protocole, non traduit) ; aucun `detail` libre n'est exposé.
 */
export function buildProblem(
  status: number,
  code: ErrorCode,
  context: ProblemContext = {},
): ProblemDetails {
  return {
    ...context.extensions,
    type: problemType(code),
    title: STATUS_CODES[status] ?? "Error",
    status,
    code,
    ...(context.instance === undefined ? {} : { instance: context.instance }),
    ...(context.requestId === undefined ? {} : { requestId: context.requestId }),
  };
}
