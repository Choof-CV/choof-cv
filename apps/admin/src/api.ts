import { createApiClient } from "../../mobile/src/services/api/client.ts";
import type { ApiError } from "../../mobile/src/services/api/types.ts";
import type { Page, Schema, StaffRole, StaffSession } from "./contracts.ts";
import { meSchema, sessionGrantedSchema } from "./contracts.ts";

export class AdminError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
export function errorMessage(error: ApiError): string {
  if (error.kind === "http") {
    const labels: Record<number, string> = {
      401: "Session expirée. Reconnectez-vous.",
      403: "Cette opération n’est pas autorisée pour votre compte.",
      404: "Cet élément n’est plus disponible.",
      409: "Cette action ne correspond plus à l’état actuel. Actualisez les données.",
      429: "Trop de demandes. Réessayez plus tard.",
      503: "Service indisponible. Réessayez plus tard.",
    };
    const erasureMessages: Record<string, string> = {
      company_retention_review_required:
        "Un rattachement à une entreprise doit être examiné avant l’effacement.",
      report_evidence_hold:
        "Ce dossier contient une preuve de signalement à conserver. La demande reste en attente.",
      audit_retention_review_required:
        "Un historique de modération nécessite un examen de conservation.",
      meeting_retention_review_required:
        "Un dossier de réunion nécessite un examen de conservation.",
      video_processing_in_progress:
        "Attendez la fin du traitement vidéo avant de reprendre l’effacement.",
    };
    const erasure = error.problem?.errors?.find(
      (e) => e.path === "erasure" && erasureMessages[e.code],
    );
    if (erasure) return erasureMessages[erasure.code] ?? "Effacement en attente.";
    const fields = error.problem?.errors
      ?.map((e) => `${e.path || "formulaire"} : ${e.code}`)
      .join(" · ");
    return fields || labels[error.status] || "La demande a échoué.";
  }
  return error.kind === "timeout"
    ? "Délai dépassé. Vérifiez l’état avant de réessayer une action."
    : "Connexion indisponible. Réessayez.";
}
export function isStaff(role: string): role is StaffRole {
  return role === "ADMIN" || role === "MODERATOR";
}
export function queryPath(path: string, values: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== "") query.set(key, value);
  return `${path}${query.size ? `?${query}` : ""}`;
}
export function createAdminApi(
  baseUrl: string,
  options: { fetch?: typeof fetch; unauthorized?: () => void } = {},
) {
  const client = createApiClient({ baseUrl, fetch: options.fetch });
  async function request<T>(
    method: "GET" | "POST" | "PUT",
    path: string,
    schema: Schema<T>,
    token?: string,
    body?: unknown,
  ): Promise<T> {
    const result =
      method === "GET"
        ? await client.get<unknown>(path, { token })
        : method === "POST"
          ? await client.post<unknown>(path, body, { token })
          : await client.put<unknown>(path, body, { token });
    if (!result.ok) {
      if (result.error.kind === "http" && result.error.status === 401 && token)
        options.unauthorized?.();
      throw new AdminError(
        errorMessage(result.error),
        result.error.kind === "http" ? result.error.status : undefined,
      );
    }
    try {
      return schema.parse(result.data);
    } catch {
      throw new AdminError("Réponse incompatible avec le contrat de l’API.");
    }
  }
  return {
    get: <T>(path: string, schema: Schema<T>, token: string) => request("GET", path, schema, token),
    post: <T>(path: string, schema: Schema<T>, token: string, body: unknown) =>
      request("POST", path, schema, token, body),
    put: <T>(path: string, schema: Schema<T>, token: string, body: unknown) =>
      request("PUT", path, schema, token, body),
    async login(identifier: string, password: string): Promise<StaffSession> {
      const grant = await request("POST", "/v1/auth/login", sessionGrantedSchema, undefined, {
        email: identifier.trim().toLowerCase(),
        password,
      });
      try {
        const verified = await request("GET", "/v1/auth/me", meSchema, grant.token);
        const role = verified.role.toUpperCase();
        if (!isStaff(role))
          throw new AdminError("Un compte administrateur ou modérateur est requis.", 403);
        return {
          token: grant.token,
          user: {
            id: verified.id,
            role,
            email: verified.email,
            phone: null,
            createdAt: verified.createdAt,
          },
        };
      } catch (error) {
        await client.post("/v1/auth/logout", undefined, { token: grant.token });
        throw error;
      }
    },
    async logout(token: string) {
      const result = await client.post("/v1/auth/logout", undefined, { token });
      if (!result.ok && !(result.error.kind === "http" && result.error.status === 401))
        throw new AdminError(errorMessage(result.error));
    },
    async media(path: string, token: string, signal: AbortSignal): Promise<Blob> {
      const response = await (options.fetch ?? fetch)(`${baseUrl}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal,
      });
      if (response.status === 401) options.unauthorized?.();
      if (!response.ok) throw new AdminError("Lecture privée indisponible.", response.status);
      return response.blob();
    },
  };
}
export type AdminApi = ReturnType<typeof createAdminApi>;
export function itemSchema<T>(key: string, schema: Schema<T>): Schema<T> {
  return {
    parse: (value) => {
      if (typeof value !== "object" || value === null) throw new Error("invalid envelope");
      return schema.parse((value as Record<string, unknown>)[key]);
    },
  };
}
export function listSchema<T>(schema: Schema<T>): Schema<Page<T>> {
  return {
    parse: (value) => {
      if (typeof value !== "object" || value === null) throw new Error("invalid list");
      const v = value as Record<string, unknown>;
      if (
        !Array.isArray(v["items"]) ||
        !(
          v["nextCursor"] === undefined ||
          v["nextCursor"] === null ||
          typeof v["nextCursor"] === "string"
        )
      )
        throw new Error("invalid page");
      return {
        items: v["items"].map((item: unknown) => schema.parse(item)),
        nextCursor: typeof v["nextCursor"] === "string" ? v["nextCursor"] : null,
      };
    },
  };
}
