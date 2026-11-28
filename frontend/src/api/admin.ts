import type {
  AssetType,
  AssetTypeInput,
  DataSourceMode,
  Role,
  RoleInput,
  User,
  UserInput,
} from "../types/admin";
import { ApiError, apiRequest } from "./client";

const STORAGE_KEYS = {
  assetTypes: "roanoke_gis_admin_asset_types_v1",
  assetTypesDirty: "roanoke_gis_admin_asset_types_dirty_v1",
  roles: "roanoke_gis_admin_roles_v1",
  rolesDirty: "roanoke_gis_admin_roles_dirty_v1",
  users: "roanoke_gis_admin_users_v1",
  usersDirty: "roanoke_gis_admin_users_dirty_v1",
} as const;

const SEED_NOW = "2026-11-27T18:00:00Z";

const DEFAULT_ASSET_TYPES: AssetType[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    code: "HYDRANT",
    label: "Fire Hydrant",
    description: "Municipal fire suppression hydrants maintained by Water Operations.",
    geometry_type: "Point",
    color: "#ef4444",
    field_schema: [
      { key: "manufacturer", label: "Manufacturer", type: "text", required: true },
      { key: "flow_psi", label: "Static Flow (PSI)", type: "number", required: true },
      { key: "nozzle_count", label: "Nozzle Count", type: "number", required: false },
      { key: "flushed_this_year", label: "Flushed This Year", type: "boolean", required: false },
    ],
    is_active: true,
    asset_count: 6,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    code: "CATCH_BASIN",
    label: "Storm Catch Basin",
    description: "Stormwater curb inlets and grated drainage basins.",
    geometry_type: "Point",
    color: "#0ea5e9",
    field_schema: [
      { key: "grate_type", label: "Grate Type", type: "text", required: true },
      { key: "depth_ft", label: "Sump Depth (ft)", type: "number", required: false },
      { key: "sump_present", label: "Sump Present", type: "boolean", required: false },
      { key: "last_cleaned", label: "Last Cleaned", type: "text", required: false },
    ],
    is_active: true,
    asset_count: 6,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    code: "STREETLIGHT",
    label: "Streetlight Pole",
    description: "Public roadway and greenway lighting poles and luminaires.",
    geometry_type: "Point",
    color: "#f59e0b",
    field_schema: [
      { key: "fixture_type", label: "Fixture Type", type: "text", required: true },
      { key: "wattage", label: "Wattage (W)", type: "number", required: true },
      { key: "pole_material", label: "Pole Material", type: "text", required: false },
      { key: "smart_sensor", label: "Smart Dimming Sensor", type: "boolean", required: false },
    ],
    is_active: true,
    asset_count: 6,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "11111111-1111-4111-8111-111111111104",
    code: "TRAFFIC_SIGN",
    label: "Traffic Sign",
    description: "Regulatory, warning, and street-name traffic signage.",
    geometry_type: "Point",
    color: "#10b981",
    field_schema: [
      { key: "mutcd_code", label: "MUTCD Code", type: "text", required: true },
      { key: "sign_text", label: "Sign Legend", type: "text", required: true },
      { key: "reflectivity_grade", label: "Sheeting Grade", type: "text", required: false },
      { key: "post_type", label: "Post Type", type: "text", required: false },
    ],
    is_active: true,
    asset_count: 6,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
];

const DEFAULT_ROLES: Role[] = [
  {
    id: "22222222-2222-4222-8222-222222222201",
    code: "ADMIN",
    name: "System Administrator",
    description: "Full administrative access across users, roles, asset schemas, and field data.",
    permissions: [
      "users:manage",
      "roles:manage",
      "asset_types:manage",
      "assets:write",
      "inspections:create",
      "work_orders:manage",
      "data:export",
    ],
    is_system: true,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "22222222-2222-4222-8222-222222222202",
    code: "SUPERVISOR",
    name: "GIS Supervisor",
    description: "Can define and edit asset types, manage work orders, and export inventories.",
    permissions: [
      "asset_types:manage",
      "assets:write",
      "inspections:create",
      "work_orders:manage",
      "data:export",
    ],
    is_system: false,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "22222222-2222-4222-8222-222222222203",
    code: "INSPECTOR",
    name: "Field Inspector",
    description: "Logs field inspections and updates assigned maintenance work orders.",
    permissions: ["inspections:create", "work_orders:manage"],
    is_system: false,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "22222222-2222-4222-8222-222222222204",
    code: "VIEWER",
    name: "Read-Only Viewer",
    description: "Can view map layers, inspect asset history, and export snapshots.",
    permissions: ["data:export"],
    is_system: false,
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
];

const DEFAULT_USERS: User[] = [
  {
    id: "33333333-3333-4333-8333-333333333301",
    full_name: "Alex Morgan",
    email: "alex.morgan@roanoke-gis.demo",
    is_active: true,
    role_ids: ["22222222-2222-4222-8222-222222222201"],
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "33333333-3333-4333-8333-333333333302",
    full_name: "Jordan Lee",
    email: "jordan.lee@roanoke-gis.demo",
    is_active: true,
    role_ids: ["22222222-2222-4222-8222-222222222202"],
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
  {
    id: "33333333-3333-4333-8333-333333333303",
    full_name: "Taylor Brooks",
    email: "taylor.brooks@roanoke-gis.demo",
    is_active: true,
    role_ids: ["22222222-2222-4222-8222-222222222203"],
    created_at: SEED_NOW,
    updated_at: SEED_NOW,
  },
];

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted browser modes
  }
}

function isSandboxFallbackError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.status === 0 ||
    error.status === 404 ||
    error.status === 405 ||
    error.status === 408 ||
    error.status >= 500
  );
}

function getLocalAssetTypes(): AssetType[] {
  const stored = readStorage<AssetType[] | null>(STORAGE_KEYS.assetTypes, null);
  if (stored && stored.length > 0) {
    return stored;
  }
  writeStorage(STORAGE_KEYS.assetTypes, DEFAULT_ASSET_TYPES);
  return DEFAULT_ASSET_TYPES;
}

function getLocalRoles(): Role[] {
  const stored = readStorage<Role[] | null>(STORAGE_KEYS.roles, null);
  if (stored && stored.length > 0) {
    return stored;
  }
  writeStorage(STORAGE_KEYS.roles, DEFAULT_ROLES);
  return DEFAULT_ROLES;
}

function getLocalUsers(): User[] {
  const stored = readStorage<User[] | null>(STORAGE_KEYS.users, null);
  if (stored) {
    return stored;
  }
  writeStorage(STORAGE_KEYS.users, DEFAULT_USERS);
  return DEFAULT_USERS;
}

// ---------------------------------------------------------------------------
// Asset Types
// ---------------------------------------------------------------------------

export async function fetchAssetTypes(): Promise<{
  items: AssetType[];
  mode: DataSourceMode;
}> {
  try {
    const items = await apiRequest<AssetType[]>(
      "/api/asset-types?include_inactive=true",
    );
    const hasLocalEdits = readStorage<boolean>(
      STORAGE_KEYS.assetTypesDirty,
      false,
    );
    if (!hasLocalEdits) {
      writeStorage(STORAGE_KEYS.assetTypes, items);
      return { items, mode: "live" };
    }
    return { items: getLocalAssetTypes(), mode: "sandbox" };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      throw error;
    }
    return { items: getLocalAssetTypes(), mode: "sandbox" };
  }
}

export async function createAssetType(input: AssetTypeInput): Promise<{
  item: AssetType;
  mode: DataSourceMode;
}> {
  const normalizedCode = input.code.trim().toUpperCase();
  const payload: AssetTypeInput = {
    ...input,
    code: normalizedCode,
    label: input.label.trim(),
    description: input.description?.trim() || null,
  };

  try {
    const created = await apiRequest<AssetType>("/api/asset-types", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const current = getLocalAssetTypes().filter((t) => t.id !== created.id);
    writeStorage(STORAGE_KEYS.assetTypes, [...current, created]);
    writeStorage(STORAGE_KEYS.assetTypesDirty, false);
    return { item: created, mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const current = getLocalAssetTypes();
    if (current.some((t) => t.code.toUpperCase() === normalizedCode)) {
      throw new ApiError(409, `Asset type code "${normalizedCode}" already exists.`);
    }

    const now = new Date().toISOString();
    const created: AssetType = {
      id: crypto.randomUUID(),
      ...payload,
      asset_count: 0,
      created_at: now,
      updated_at: now,
    };
    writeStorage(STORAGE_KEYS.assetTypes, [...current, created]);
    writeStorage(STORAGE_KEYS.assetTypesDirty, true);
    return { item: created, mode: "sandbox" };
  }
}

export async function updateAssetType(
  id: string,
  input: AssetTypeInput,
): Promise<{ item: AssetType; mode: DataSourceMode }> {
  const normalizedCode = input.code.trim().toUpperCase();
  const payload: AssetTypeInput = {
    ...input,
    code: normalizedCode,
    label: input.label.trim(),
    description: input.description?.trim() || null,
  };

  try {
    const updated = await apiRequest<AssetType>(`/api/asset-types/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    const current = getLocalAssetTypes();
    writeStorage(
      STORAGE_KEYS.assetTypes,
      current.map((item) => (item.id === id ? updated : item)),
    );
    writeStorage(STORAGE_KEYS.assetTypesDirty, false);
    return { item: updated, mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const current = getLocalAssetTypes();
    const existing = current.find((item) => item.id === id);
    if (!existing) {
      throw new ApiError(404, "Asset type not found.");
    }
    if (
      current.some(
        (item) => item.id !== id && item.code.toUpperCase() === normalizedCode,
      )
    ) {
      throw new ApiError(409, `Asset type code "${normalizedCode}" already exists.`);
    }

    const updated: AssetType = {
      ...existing,
      ...payload,
      updated_at: new Date().toISOString(),
    };
    writeStorage(
      STORAGE_KEYS.assetTypes,
      current.map((item) => (item.id === id ? updated : item)),
    );
    writeStorage(STORAGE_KEYS.assetTypesDirty, true);
    return { item: updated, mode: "sandbox" };
  }
}

export async function deleteAssetType(
  id: string,
): Promise<{ mode: DataSourceMode }> {
  try {
    await apiRequest<void>(`/api/asset-types/${id}`, { method: "DELETE" });
    const current = getLocalAssetTypes();
    writeStorage(
      STORAGE_KEYS.assetTypes,
      current.filter((item) => item.id !== id),
    );
    writeStorage(STORAGE_KEYS.assetTypesDirty, false);
    return { mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const current = getLocalAssetTypes();
    const target = current.find((item) => item.id === id);
    if (!target) {
      throw new ApiError(404, "Asset type not found.");
    }
    if (target.asset_count > 0) {
      throw new ApiError(
        409,
        `Cannot delete "${target.label}" because ${target.asset_count} asset(s) still reference it. Archive it instead.`,
      );
    }

    writeStorage(
      STORAGE_KEYS.assetTypes,
      current.filter((item) => item.id !== id),
    );
    writeStorage(STORAGE_KEYS.assetTypesDirty, true);
    return { mode: "sandbox" };
  }
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export async function fetchRoles(): Promise<{
  items: Role[];
  mode: DataSourceMode;
}> {
  try {
    const items = await apiRequest<Role[]>("/api/roles");
    const hasLocalEdits = readStorage<boolean>(STORAGE_KEYS.rolesDirty, false);
    if (!hasLocalEdits) {
      writeStorage(STORAGE_KEYS.roles, items);
      return { items, mode: "live" };
    }
    return { items: getLocalRoles(), mode: "sandbox" };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      throw error;
    }
    return { items: getLocalRoles(), mode: "sandbox" };
  }
}

export async function createRole(input: RoleInput): Promise<{
  item: Role;
  mode: DataSourceMode;
}> {
  const normalizedCode = input.code.trim().toUpperCase();
  const payload: RoleInput = {
    code: normalizedCode,
    name: input.name.trim(),
    description: input.description.trim(),
    permissions: Array.from(new Set(input.permissions)),
  };

  try {
    const created = await apiRequest<Role>("/api/roles", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const current = getLocalRoles().filter((r) => r.id !== created.id);
    writeStorage(STORAGE_KEYS.roles, [...current, created]);
    writeStorage(STORAGE_KEYS.rolesDirty, false);
    return { item: created, mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const roles = getLocalRoles();
    if (roles.some((r) => r.code.toUpperCase() === normalizedCode)) {
      throw new ApiError(409, `Role code "${normalizedCode}" already exists.`);
    }

    const now = new Date().toISOString();
    const created: Role = {
      id: crypto.randomUUID(),
      ...payload,
      is_system: false,
      created_at: now,
      updated_at: now,
    };
    writeStorage(STORAGE_KEYS.roles, [...roles, created]);
    writeStorage(STORAGE_KEYS.rolesDirty, true);
    return { item: created, mode: "sandbox" };
  }
}

export async function updateRole(
  id: string,
  input: RoleInput,
): Promise<{ item: Role; mode: DataSourceMode }> {
  const normalizedCode = input.code.trim().toUpperCase();
  const payload: RoleInput = {
    code: normalizedCode,
    name: input.name.trim(),
    description: input.description.trim(),
    permissions: Array.from(new Set(input.permissions)),
  };

  try {
    const updated = await apiRequest<Role>(`/api/roles/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    const roles = getLocalRoles();
    writeStorage(
      STORAGE_KEYS.roles,
      roles.map((r) => (r.id === id ? updated : r)),
    );
    writeStorage(STORAGE_KEYS.rolesDirty, false);
    return { item: updated, mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const roles = getLocalRoles();
    const existing = roles.find((r) => r.id === id);
    if (!existing) {
      throw new ApiError(404, "Role not found.");
    }
    if (
      roles.some((r) => r.id !== id && r.code.toUpperCase() === normalizedCode)
    ) {
      throw new ApiError(409, `Role code "${normalizedCode}" already exists.`);
    }

    const updated: Role = {
      ...existing,
      code: existing.is_system ? existing.code : normalizedCode,
      name: payload.name,
      description: payload.description,
      permissions: payload.permissions,
      updated_at: new Date().toISOString(),
    };
    writeStorage(
      STORAGE_KEYS.roles,
      roles.map((r) => (r.id === id ? updated : r)),
    );
    writeStorage(STORAGE_KEYS.rolesDirty, true);
    return { item: updated, mode: "sandbox" };
  }
}

export async function deleteRole(
  id: string,
): Promise<{ mode: DataSourceMode }> {
  try {
    await apiRequest<void>(`/api/roles/${id}`, { method: "DELETE" });
    const roles = getLocalRoles();
    writeStorage(
      STORAGE_KEYS.roles,
      roles.filter((r) => r.id !== id),
    );
    writeStorage(STORAGE_KEYS.rolesDirty, false);
    return { mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const roles = getLocalRoles();
    const users = getLocalUsers();
    const target = roles.find((r) => r.id === id);
    if (!target) {
      throw new ApiError(404, "Role not found.");
    }
    if (target.is_system) {
      throw new ApiError(409, `System role "${target.name}" cannot be deleted.`);
    }

    const assignedCount = users.filter((u) => u.role_ids.includes(id)).length;
    if (assignedCount > 0) {
      throw new ApiError(
        409,
        `Cannot delete "${target.name}" while it is assigned to ${assignedCount} user(s). Unassign them first.`,
      );
    }

    writeStorage(
      STORAGE_KEYS.roles,
      roles.filter((r) => r.id !== id),
    );
    writeStorage(STORAGE_KEYS.rolesDirty, true);
    return { mode: "sandbox" };
  }
}

// ---------------------------------------------------------------------------
// Users & Role Assignments
// ---------------------------------------------------------------------------

export async function fetchUsers(): Promise<{
  items: User[];
  mode: DataSourceMode;
}> {
  try {
    const items = await apiRequest<User[]>("/api/users?include_inactive=true");
    const hasLocalEdits = readStorage<boolean>(STORAGE_KEYS.usersDirty, false);
    if (!hasLocalEdits) {
      writeStorage(STORAGE_KEYS.users, items);
      return { items, mode: "live" };
    }
    return { items: getLocalUsers(), mode: "sandbox" };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      throw error;
    }
    return { items: getLocalUsers(), mode: "sandbox" };
  }
}

export async function createUser(input: UserInput): Promise<{
  item: User;
  mode: DataSourceMode;
}> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const baseUserFields = {
    full_name: input.full_name.trim(),
    email: normalizedEmail,
    is_active: input.is_active,
    role_ids: Array.from(new Set(input.role_ids)),
  };
  const payload: UserInput =
    input.password && input.password.trim()
      ? { ...baseUserFields, password: input.password }
      : baseUserFields;

  try {
    const created = await apiRequest<User>("/api/users", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const users = getLocalUsers().filter((u) => u.id !== created.id);
    writeStorage(STORAGE_KEYS.users, [...users, created]);
    writeStorage(STORAGE_KEYS.usersDirty, false);
    return { item: created, mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const users = getLocalUsers();
    if (users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      throw new ApiError(
        409,
        `A user with email "${normalizedEmail}" already exists.`,
      );
    }

    const now = new Date().toISOString();
    const created: User = {
      id: crypto.randomUUID(),
      ...baseUserFields,
      created_at: now,
      updated_at: now,
    };
    writeStorage(STORAGE_KEYS.users, [...users, created]);
    writeStorage(STORAGE_KEYS.usersDirty, true);
    return { item: created, mode: "sandbox" };
  }
}

export async function updateUser(
  id: string,
  input: UserInput,
): Promise<{ item: User; mode: DataSourceMode }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const baseUserFields = {
    full_name: input.full_name.trim(),
    email: normalizedEmail,
    is_active: input.is_active,
    role_ids: Array.from(new Set(input.role_ids)),
  };
  const payload: UserInput =
    input.password && input.password.trim()
      ? { ...baseUserFields, password: input.password }
      : baseUserFields;

  try {
    const updated = await apiRequest<User>(`/api/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    const users = getLocalUsers();
    writeStorage(
      STORAGE_KEYS.users,
      users.map((u) => (u.id === id ? updated : u)),
    );
    writeStorage(STORAGE_KEYS.usersDirty, false);
    return { item: updated, mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const users = getLocalUsers();
    const existing = users.find((u) => u.id === id);
    if (!existing) {
      throw new ApiError(404, "User not found.");
    }
    if (
      users.some((u) => u.id !== id && u.email.toLowerCase() === normalizedEmail)
    ) {
      throw new ApiError(
        409,
        `A user with email "${normalizedEmail}" already exists.`,
      );
    }

    const updated: User = {
      ...existing,
      ...baseUserFields,
      updated_at: new Date().toISOString(),
    };
    writeStorage(
      STORAGE_KEYS.users,
      users.map((u) => (u.id === id ? updated : u)),
    );
    writeStorage(STORAGE_KEYS.usersDirty, true);
    return { item: updated, mode: "sandbox" };
  }
}

export async function assignUserRoles(
  userId: string,
  roleIds: string[],
): Promise<{ item: User; mode: DataSourceMode }> {
  const uniqueRoleIds = Array.from(new Set(roleIds));

  try {
    const updated = await apiRequest<User>(`/api/users/${userId}/roles`, {
      method: "PUT",
      body: JSON.stringify({ role_ids: uniqueRoleIds }),
    });
    const users = getLocalUsers();
    writeStorage(
      STORAGE_KEYS.users,
      users.map((u) => (u.id === userId ? updated : u)),
    );
    writeStorage(STORAGE_KEYS.usersDirty, false);
    return { item: updated, mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const users = getLocalUsers();
    const existing = users.find((u) => u.id === userId);
    if (!existing) {
      throw new ApiError(404, "User not found.");
    }

    const updated: User = {
      ...existing,
      role_ids: uniqueRoleIds,
      updated_at: new Date().toISOString(),
    };
    writeStorage(
      STORAGE_KEYS.users,
      users.map((u) => (u.id === userId ? updated : u)),
    );
    writeStorage(STORAGE_KEYS.usersDirty, true);
    return { item: updated, mode: "sandbox" };
  }
}

export async function deleteUser(
  id: string,
): Promise<{ mode: DataSourceMode }> {
  try {
    await apiRequest<void>(`/api/users/${id}`, { method: "DELETE" });
    const users = getLocalUsers();
    writeStorage(
      STORAGE_KEYS.users,
      users.filter((u) => u.id !== id),
    );
    writeStorage(STORAGE_KEYS.usersDirty, false);
    return { mode: "live" };
  } catch (error) {
    if (!isSandboxFallbackError(error)) {
      throw error;
    }

    const users = getLocalUsers();
    writeStorage(
      STORAGE_KEYS.users,
      users.filter((u) => u.id !== id),
    );
    writeStorage(STORAGE_KEYS.usersDirty, true);
    return { mode: "sandbox" };
  }
}

export async function resetAdminSandbox(): Promise<{
  assetTypes: AssetType[];
  assetTypesMode: DataSourceMode;
  roles: Role[];
  rolesMode: DataSourceMode;
  users: User[];
  usersMode: DataSourceMode;
}> {
  window.localStorage.removeItem(STORAGE_KEYS.assetTypes);
  window.localStorage.removeItem(STORAGE_KEYS.assetTypesDirty);
  window.localStorage.removeItem(STORAGE_KEYS.roles);
  window.localStorage.removeItem(STORAGE_KEYS.rolesDirty);
  window.localStorage.removeItem(STORAGE_KEYS.users);
  window.localStorage.removeItem(STORAGE_KEYS.usersDirty);

  const [assetTypesResult, rolesResult, usersResult] = await Promise.all([
    fetchAssetTypes(),
    fetchRoles(),
    fetchUsers(),
  ]);

  return {
    assetTypes: assetTypesResult.items,
    assetTypesMode: assetTypesResult.mode,
    roles: rolesResult.items,
    rolesMode: rolesResult.mode,
    users: usersResult.items,
    usersMode: usersResult.mode,
  };
}
