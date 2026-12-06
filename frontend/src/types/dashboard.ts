import type { UserDomain } from "./admin";

export type SavedSearchModule = "operations" | "permits";
export type SavedSearchEntityType =
  | "work_orders"
  | "inspections"
  | "permits"
  | "permit_tasks";

export interface Domain {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SavedSearchFilterConfig {
  status?: string[];
  priority?: string[];
  overdue?: boolean;
  assigned_to?: string;
  has_asset?: boolean;
  unpaid_required?: boolean;
  permit_subtype_id?: string;
  search?: string;
}

export interface SavedSearch {
  id: string;
  domain_id: string;
  module: SavedSearchModule;
  entity_type: SavedSearchEntityType;
  name: string;
  description: string | null;
  filter_config: SavedSearchFilterConfig;
  is_shared: boolean;
  created_by: string | null;
  show_on_dashboard: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface SavedSearchInput {
  module: SavedSearchModule;
  entity_type: SavedSearchEntityType;
  name: string;
  description?: string | null;
  filter_config: SavedSearchFilterConfig;
  is_shared: boolean;
  show_on_dashboard: boolean;
  sort_order?: number;
}

export interface DashboardCard {
  saved_search: SavedSearch;
  count: number;
}

export interface AssignedItem {
  id: string;
  entity_type: SavedSearchEntityType;
  title: string;
  subtitle: string | null;
  status: string;
  priority: string | null;
  due_date: string | null;
  is_overdue: boolean;
  asset_id: string | null;
  permit_id: string | null;
}

export interface OperationsDashboard {
  domain: UserDomain | null;
  cards: DashboardCard[];
  assigned_to_me: AssignedItem[];
  counts: Record<string, number>;
}

export interface PermitsDashboard {
  domain: UserDomain | null;
  cards: DashboardCard[];
  assigned_to_me: AssignedItem[];
  counts: Record<string, number>;
}

export interface UserLookupItem {
  id: string;
  full_name: string;
  email: string;
}
