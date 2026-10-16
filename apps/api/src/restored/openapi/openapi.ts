import type { INestApplication } from "@nestjs/common";
import {
  DocumentBuilder,
  type OpenAPIObject,
  type SchemaObject,
  SwaggerModule,
} from "@nestjs/swagger";
import { z } from "zod";
import { problemDetailsSchema } from "../common/errors/problem-details.js";

/** Emplacements locaux de la documentation (hors versionnement, comme `/health`). */
export const OPENAPI_JSON_PATH = "/openapi.json";
export const OPENAPI_UI_PATH = "docs";

/** Schéma OpenAPI 3.0 produit par Zod lui-même (D-005, validation Zod + OpenAPI). */
export function zodToOpenApi(schema: z.ZodType): SchemaObject {
  const json: Record<string, unknown> = { ...z.toJSONSchema(schema, { target: "openapi-3.0" }) };
  delete json["$schema"];
  return json as SchemaObject;
}

/** Référence au composant d'erreur RFC 9457, pour les décorateurs de réponse. */
export const PROBLEM_DETAILS_REF = { $ref: "#/components/schemas/ProblemDetails" } as const;

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("CHOOF CV API")
    .setDescription(
      "API REST de CHOOF CV. Erreurs : RFC 9457 (application/problem+json), codes stables `code`.",
    )
    .setVersion("1")
    .addBearerAuth({ type: "http", scheme: "bearer", description: "Jeton de session opaque" })
    .build();
  const document = SwaggerModule.createDocument(app, config);
  document.components = {
    ...document.components,
    schemas: {
      ...document.components?.schemas,
      ProblemDetails: zodToOpenApi(problemDetailsSchema),
    },
  };
  return document;
}

export function setupOpenApi(app: INestApplication): void {
  SwaggerModule.setup(OPENAPI_UI_PATH, app, () => buildOpenApiDocument(app), {
    jsonDocumentUrl: OPENAPI_JSON_PATH,
    raw: ["json"],
    // Pas de validateur en ligne (validator.swagger.io) : l'interface n'appelle aucun service externe.
    swaggerOptions: { validatorUrl: null },
  });
}
