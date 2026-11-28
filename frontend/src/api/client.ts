import { API_BASE_URL } from "../config/map";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { timeoutMs = 15000, headers, ...init } = options;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${API_BASE_URL}${normalizedPath}`;

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
    });

    if (!response.ok) {
      let message = `Request failed with HTTP ${response.status}`;
      try {
        const body = (await response.json()) as { detail?: string; message?: string };
        if (typeof body.detail === "string" && body.detail.trim()) {
          message = body.detail;
        } else if (typeof body.message === "string" && body.message.trim()) {
          message = body.message;
        }
      } catch {
        // Ignore non-JSON error bodies
      }
      throw new ApiError(response.status, message);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(408, "API request timed out (server may still be waking up)");
    }
    const detail = error instanceof Error ? error.message : "Network request failed";
    throw new ApiError(0, detail);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export interface HealthResponse {
  status: string;
  database_configured: boolean;
}

export async function checkApiHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/health", { timeoutMs: 45000 });
}
