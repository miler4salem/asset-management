import type {
  AssetType,
  AssetTypeInput,
  Role,
  RoleInput,
  User,
  UserInput,
} from "../types/admin";
import { apiRequest } from "./client";

const ADMIN_TIMEOUT_MS = 25000;

function normalizeAssetTypePayload(input: AssetTypeInput): AssetTypeInput {
  return {
    ...input,
    code: input.code.trim().toUpperCase(),
    label: input.label.trim(),
    description: input.description?.trim() || null,
  };
}

function normalizeRolePayload(input: RoleInput): RoleInput {
  return {
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    description: input.description.trim(),
    permissions: Array.from(new Set(input.permissions)),
  };
}

function normalizeUserPayload(input: UserInput): UserInput {
  const base: UserInput = {
    full_name: input.full_name.trim(),
    email: input.email.trim().toLowerCase(),
    is_active: input.is_active,
    role_ids: Array.from(new Set(input.role_ids)),
  };
  if (input.domain_ids !== undefined) {
    base.domain_ids = Array.from(new Set(input.domain_ids));
  }
  if (input.default_domain_id !== undefined) {
    base.default_domain_id = input.default_domain_id;
  }
  if (input.password && input.password.trim()) {
    base.password = input.password;
  }
  return base;
}

// ---------------------------------------------------------------------------
// Asset Types
// ---------------------------------------------------------------------------

export async function fetchAssetTypes(): Promise<AssetType[]> {
  return apiRequest<AssetType[]>("/api/asset-types?include_inactive=true", {
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function createAssetType(
  input: AssetTypeInput,
): Promise<AssetType> {
  return apiRequest<AssetType>("/api/asset-types", {
    method: "POST",
    body: JSON.stringify(normalizeAssetTypePayload(input)),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function updateAssetType(
  id: string,
  input: AssetTypeInput,
): Promise<AssetType> {
  return apiRequest<AssetType>(`/api/asset-types/${id}`, {
    method: "PATCH",
    body: JSON.stringify(normalizeAssetTypePayload(input)),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function deleteAssetType(id: string): Promise<void> {
  return apiRequest<void>(`/api/asset-types/${id}`, {
    method: "DELETE",
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export async function fetchRoles(): Promise<Role[]> {
  return apiRequest<Role[]>("/api/roles", {
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function createRole(input: RoleInput): Promise<Role> {
  return apiRequest<Role>("/api/roles", {
    method: "POST",
    body: JSON.stringify(normalizeRolePayload(input)),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function updateRole(id: string, input: RoleInput): Promise<Role> {
  return apiRequest<Role>(`/api/roles/${id}`, {
    method: "PATCH",
    body: JSON.stringify(normalizeRolePayload(input)),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function deleteRole(id: string): Promise<void> {
  return apiRequest<void>(`/api/roles/${id}`, {
    method: "DELETE",
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

// ---------------------------------------------------------------------------
// Users & Role Assignments
// ---------------------------------------------------------------------------

export async function fetchUsers(): Promise<User[]> {
  return apiRequest<User[]>("/api/users?include_inactive=true", {
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function createUser(input: UserInput): Promise<User> {
  return apiRequest<User>("/api/users", {
    method: "POST",
    body: JSON.stringify(normalizeUserPayload(input)),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function updateUser(id: string, input: UserInput): Promise<User> {
  return apiRequest<User>(`/api/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(normalizeUserPayload(input)),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function assignUserRoles(
  userId: string,
  roleIds: string[],
): Promise<User> {
  return apiRequest<User>(`/api/users/${userId}/roles`, {
    method: "PUT",
    body: JSON.stringify({ role_ids: Array.from(new Set(roleIds)) }),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function assignUserDomains(
  userId: string,
  domainIds: string[],
  defaultDomainId?: string | null,
): Promise<User> {
  return apiRequest<User>(`/api/users/${userId}/domains`, {
    method: "PUT",
    body: JSON.stringify({
      domain_ids: Array.from(new Set(domainIds)),
      default_domain_id: defaultDomainId ?? null,
    }),
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}

export async function deleteUser(id: string): Promise<void> {
  return apiRequest<void>(`/api/users/${id}`, {
    method: "DELETE",
    timeoutMs: ADMIN_TIMEOUT_MS,
  });
}
