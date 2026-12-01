import { API_BASE_URL } from "../config/map";

const AUTH_TOKEN_STORAGE_KEY = "roanoke_gis_auth_token_v1";

let unauthorizedHandler: (() => void) | null = null;

export function getAuthToken(): string | null {
  try {
    return window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  try {
    window.sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors in restricted browser modes
  }
}

export function clearAuthToken(): void {
  try {
    window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  skipAuth?: boolean;
}

export async function apiFetchResponse(
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  const { timeoutMs = 15000, skipAuth = false, headers, ...init } = options;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${API_BASE_URL}${normalizedPath}`;
  const token = skipAuth ? null : getAuthToken();

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

    if (!response.ok) {
      let message = `Request failed with HTTP ${response.status}`;
      try {
        const body = (await response.json()) as {
          detail?: string | Array<{ msg?: string }>;
          message?: string;
        };
        if (typeof body.detail === "string" && body.detail.trim()) {
          message = body.detail;
        } else if (Array.isArray(body.detail) && body.detail.length > 0) {
          const firstMsg = body.detail[0]?.msg;
          if (typeof firstMsg === "string" && firstMsg.trim()) {
            message = firstMsg;
          }
        } else if (typeof body.message === "string" && body.message.trim()) {
          message = body.message;
        }
      } catch {
        // Ignore non-JSON error bodies
      }

      if (response.status === 401 && !skipAuth) {
        clearAuthToken();
        unauthorizedHandler?.();
      }
      throw new ApiError(response.status, message);
    }

    return response;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(
        408,
        "API request timed out (server may still be waking up)",
      );
    }
    const detail =
      error instanceof Error ? error.message : "Network request failed";
    throw new ApiError(0, detail);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await apiFetchResponse(path, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export interface HealthResponse {
  status: string;
  database_configured: boolean;
}

export async function checkApiHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/health", {
    timeoutMs: 45000,
    skipAuth: true,
  });
}
