import type { AuthUser, LoginResponse } from "../types/admin";
import { apiRequest } from "./client";

export async function loginWithPassword(
  email: string,
  password: string,
): Promise<LoginResponse> {
  return apiRequest<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
    }),
    skipAuth: true,
    timeoutMs: 45000,
  });
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  return apiRequest<AuthUser>("/api/auth/me", {
    timeoutMs: 20000,
  });
}
