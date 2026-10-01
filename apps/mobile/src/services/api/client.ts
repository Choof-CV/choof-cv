import { DEFAULT_TIMEOUT_MS, resolveBaseUrl } from "./config.ts";
import { createRequestId, REQUEST_ID_HEADER, REQUEST_ID_PATTERN } from "./requestId.ts";
import type { ApiError, ApiResult, ProblemDetails } from "./types.ts";

export interface ApiClientOptions {
  /** Adresse brute de l'API (`EXPO_PUBLIC_API_URL`), validée à chaque appel. */
  baseUrl: string | undefined;
  timeoutMs?: number;
  /** Injectables pour les tests. */
  fetch?: typeof fetch;
  createRequestId?: () => string;
  now?: () => number;
}

export interface RequestOptions {
  /** Jeton de session : envoyé en `Authorization: Bearer`, jamais journalisé. */
  token?: string;
  /** Délai propre à cet appel (ex. envoi d'un fichier), à la place du délai par défaut. */
  timeoutMs?: number;
}

export interface ApiClient {
  readonly baseUrl: string | undefined;
  get<T>(path: string, options?: RequestOptions): Promise<ApiResult<T>>;
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<ApiResult<T>>;
  put<T>(path: string, body: unknown, options?: RequestOptions): Promise<ApiResult<T>>;
  /** Envoi de fichiers (`multipart/form-data`, frontière fixée par la plateforme) ; PUT par défaut. */
  upload<T>(
    path: string,
    form: FormData,
    options?: RequestOptions & { method?: "POST" | "PUT" },
  ): Promise<ApiResult<T>>;
  /** Suppression : réponse 204 sans corps (`data` vaut alors `undefined`). */
  delete<T = undefined>(path: string, options?: RequestOptions): Promise<ApiResult<T>>;
}

function isProblem(value: unknown): value is ProblemDetails {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate["code"] === "string" && typeof candidate["status"] === "number";
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const doFetch = options.fetch ?? fetch;
  const newRequestId = options.createRequestId ?? createRequestId;
  const now = options.now ?? Date.now;
  const resolved = resolveBaseUrl(options.baseUrl);

  async function request<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body: unknown,
    requestOptions: RequestOptions = {},
  ): Promise<ApiResult<T>> {
    const started = now();
    let requestId = newRequestId();
    const fail = (error: ApiError): ApiResult<T> => ({
      ok: false,
      error,
      requestId,
      durationMs: now() - started,
    });

    if (!resolved.ok) {
      return fail({ kind: "config", reason: resolved.reason });
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      [REQUEST_ID_HEADER]: requestId,
    };
    // Formulaire multipart : l'en-tête Content-Type (avec sa frontière) est posé par `fetch`.
    const form = typeof FormData !== "undefined" && body instanceof FormData ? body : undefined;
    if (body !== undefined && form === undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (requestOptions.token !== undefined) {
      headers["Authorization"] = `Bearer ${requestOptions.token}`;
    }

    const limitMs = requestOptions.timeoutMs ?? timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);
    let response: Response;
    try {
      response = await doFetch(`${resolved.baseUrl}${path}`, {
        method,
        headers,
        body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
        signal: controller.signal,
      });
    } catch (error) {
      return controller.signal.aborted
        ? fail({ kind: "timeout", timeoutMs: limitMs })
        : fail({
            kind: "network",
            message: error instanceof Error ? error.message : String(error),
          });
    } finally {
      clearTimeout(timer);
    }

    // L'API renvoie l'identifiant retenu (le nôtre s'il est valide) : on garde celui du serveur.
    const echoed = response.headers.get(REQUEST_ID_HEADER);
    if (echoed !== null && REQUEST_ID_PATTERN.test(echoed)) {
      requestId = echoed;
    }

    let parsed: unknown;
    try {
      const text = await response.text();
      parsed = text === "" ? undefined : JSON.parse(text);
    } catch {
      return fail({ kind: "parse", status: response.status });
    }

    if (!response.ok) {
      return fail({
        kind: "http",
        status: response.status,
        problem: isProblem(parsed) ? parsed : undefined,
      });
    }
    return {
      ok: true,
      data: parsed as T,
      status: response.status,
      requestId,
      durationMs: now() - started,
    };
  }

  return {
    baseUrl: resolved.ok ? resolved.baseUrl : undefined,
    get: (path, requestOptions) => request("GET", path, undefined, requestOptions),
    post: (path, body, requestOptions) => request("POST", path, body, requestOptions),
    put: (path, body, requestOptions) => request("PUT", path, body, requestOptions),
    upload: (path, form, requestOptions) =>
      request(requestOptions?.method ?? "PUT", path, form, requestOptions),
    delete: (path, requestOptions) => request("DELETE", path, undefined, requestOptions),
  };
}
