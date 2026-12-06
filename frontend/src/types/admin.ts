export type FieldDataType = "text" | "number" | "boolean" | "date";

export interface FieldSchemaItem {
  key: string;
  label: string;
  type: FieldDataType;
  required: boolean;
}

export type GeometryType = "Point" | "LineString" | "Polygon";

export interface AssetType {
  id: string;
  code: string;
  label: string;
  description: string | null;
  geometry_type: GeometryType;
  color: string;
  field_schema: FieldSchemaItem[];
  is_active: boolean;
  asset_count: number;
  created_at: string;
  updated_at: string;
}

export interface AssetTypeInput {
  code: string;
  label: string;
  description: string | null;
  geometry_type: GeometryType;
  color: string;
  field_schema: FieldSchemaItem[];
  is_active: boolean;
}

export type PermissionKey =
  | "users:manage"
  | "roles:manage"
  | "asset_types:manage"
  | "assets:write"
  | "inspections:create"
  | "work_orders:manage"
  | "data:export"
  | "permits:manage"
  | "permits:review"
  | "permits:config"
  | "permits:payments"
  | "audit:view";

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
}

export const PERMISSIONS_CATALOG: PermissionDefinition[] = [
  {
    key: "users:manage",
    label: "Manage Users",
    description: "Create, edit, activate/deactivate, and assign roles to users.",
  },
  {
    key: "roles:manage",
    label: "Manage Roles",
    description: "Create, edit, and delete custom roles and permission sets.",
  },
  {
    key: "asset_types:manage",
    label: "Manage Asset Types",
    description: "Create, edit, archive, and delete asset type schemas.",
  },
  {
    key: "assets:write",
    label: "Create & Edit Assets",
    description: "Place new assets on the map and update asset metadata.",
  },
  {
    key: "inspections:create",
    label: "Log Inspections",
    description: "Record field inspections and update condition scores.",
  },
  {
    key: "work_orders:manage",
    label: "Manage Work Orders",
    description: "Create, assign, and transition maintenance work orders.",
  },
  {
    key: "data:export",
    label: "Export Data",
    description: "Download GeoJSON and CSV asset inventories.",
  },
  {
    key: "permits:manage",
    label: "Manage Permits & Parties",
    description: "Create, edit, submit, and issue permits, parties, and licenses.",
  },
  {
    key: "permits:review",
    label: "Review Permit Tasks",
    description: "Update, approve, waive, or request revisions on permit workflow tasks.",
  },
  {
    key: "permits:config",
    label: "Configure Permitting",
    description: "Manage permit types, subtypes, workflow templates, and fee schedules.",
  },
  {
    key: "permits:payments",
    label: "Process Permit Payments",
    description: "Assess or waive permit fees and record financial payments.",
  },
  {
    key: "audit:view",
    label: "View Audit Logs",
    description: "Inspect unified row-level audit log history across modules.",
  },
];

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
  is_system: boolean;
  user_count?: number;
  created_at: string;
  updated_at: string;
}

export interface RoleInput {
  code: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
}

export interface UserRoleSummary {
  id: string;
  code: string;
  name: string;
}

export interface UserDomain {
  id: string;
  code: string;
  name: string;
  is_default: boolean;
}

export interface User {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  role_ids: string[];
  roles?: UserRoleSummary[];
  domain_ids?: string[];
  domains?: UserDomain[];
  default_domain_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserInput {
  full_name: string;
  email: string;
  is_active: boolean;
  role_ids: string[];
  domain_ids?: string[];
  default_domain_id?: string | null;
  password?: string;
}

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  role_ids: string[];
  roles: UserRoleSummary[];
  permissions: PermissionKey[];
  domains: UserDomain[];
  default_domain_id: string | null;
  active_domain_id: string | null;
  active_domain: UserDomain | null;
}

export interface LoginResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  user: AuthUser;
}

export type ApiConnectionStatus = "checking" | "online" | "offline";

export interface ApiHealthState {
  status: ApiConnectionStatus;
  databaseConfigured?: boolean;
  checkedAt?: string;
  error?: string;
}
