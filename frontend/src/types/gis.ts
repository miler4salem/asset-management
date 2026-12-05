import type { AssetType } from "./admin";

export type AssetStatus =
  | "active"
  | "needs_repair"
  | "out_of_service"
  | "retired";

export type WorkOrderStatus =
  | "open"
  | "in_progress"
  | "completed"
  | "cancelled";

export type WorkOrderPriority = "low" | "medium" | "high" | "critical";

export type InspectionStatus = "scheduled" | "completed" | "cancelled";

export type ScheduleTaskType = "inspection" | "work_order";

export interface AssetGeoJsonProperties {
  id: string;
  asset_tag: string;
  name: string;
  asset_type_id: string;
  asset_type_code: string;
  asset_type_label: string;
  asset_type_color: string;
  status: AssetStatus;
  condition_score: number | null;
  install_date: string | null;
  attributes: Record<string, unknown>;
  inspection_count: number;
  open_work_order_count: number;
  updated_at: string;
  distance_m?: number;
}

export interface PointGeometry {
  type: "Point";
  coordinates: [number, number];
}

export interface AssetGeoJsonFeature {
  type: "Feature";
  id: string;
  geometry: PointGeometry;
  properties: AssetGeoJsonProperties;
}

export interface AssetFeatureCollection {
  type: "FeatureCollection";
  features: AssetGeoJsonFeature[];
}

export interface AutoCreatedInspection {
  id: string;
  asset_id: string;
  due_date: string | null;
  notes: string | null;
  triggered_by_inspection_id: string | null;
}

export interface Inspection {
  id: string;
  asset_id: string;
  asset_tag: string | null;
  asset_name: string | null;
  inspector_name: string;
  status: InspectionStatus;
  condition_score: number | null;
  notes: string | null;
  due_date: string | null;
  is_overdue: boolean;
  inspected_at: string | null;
  result_code_id: string | null;
  result_code: string | null;
  result_code_label: string | null;
  result_code_color: string | null;
  schedule_id: string | null;
  schedule_name: string | null;
  triggered_by_inspection_id: string | null;
  auto_created_inspection?: AutoCreatedInspection | null;
  created_at: string;
}

export interface InspectionCreateInput {
  status?: InspectionStatus;
  condition_score?: number | null;
  inspector_name?: string | null;
  notes?: string | null;
  due_date?: string | null;
  inspected_at?: string | null;
  result_code_id?: string | null;
}

export interface InspectionUpdateInput {
  status?: InspectionStatus;
  condition_score?: number | null;
  inspector_name?: string | null;
  notes?: string | null;
  due_date?: string | null;
  inspected_at?: string | null;
  result_code_id?: string | null;
}

export interface WorkOrder {
  id: string;
  asset_id: string;
  asset_tag: string | null;
  asset_name: string | null;
  asset_type_code: string | null;
  asset_type_label: string | null;
  inspection_id: string | null;
  schedule_id: string | null;
  schedule_name: string | null;
  title: string;
  description: string | null;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  estimated_cost: number | null;
  due_date: string | null;
  is_overdue: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkOrderCreateInput {
  asset_id: string;
  inspection_id?: string | null;
  title: string;
  description?: string | null;
  priority: WorkOrderPriority;
  status?: WorkOrderStatus;
  estimated_cost?: number | null;
  due_date?: string | null;
}

export interface WorkOrderUpdateInput {
  inspection_id?: string | null;
  title?: string;
  description?: string | null;
  priority?: WorkOrderPriority;
  status?: WorkOrderStatus;
  estimated_cost?: number | null;
  due_date?: string | null;
  completed_at?: string | null;
}

export interface AssetDetail {
  id: string;
  asset_tag: string;
  name: string;
  status: AssetStatus;
  condition_score: number | null;
  install_date: string | null;
  attributes: Record<string, unknown>;
  longitude: number;
  latitude: number;
  geometry: PointGeometry;
  asset_type: AssetType;
  inspections: Inspection[];
  work_orders: WorkOrder[];
  created_at: string;
  updated_at: string;
}

export interface AssetCreateInput {
  asset_tag?: string | null;
  asset_type_id: string;
  name: string;
  status: AssetStatus;
  condition_score?: number | null;
  install_date?: string | null;
  attributes: Record<string, unknown>;
  longitude: number;
  latitude: number;
}

export interface AssetUpdateInput {
  asset_tag?: string | null;
  asset_type_id?: string;
  name?: string;
  status?: AssetStatus;
  condition_score?: number | null;
  install_date?: string | null;
  attributes?: Record<string, unknown>;
  longitude?: number;
  latitude?: number;
}

export interface AssetTypeMetric {
  id: string;
  code: string;
  label: string;
  color: string;
  count: number;
}

export interface WorkOrderMetrics {
  total: number;
  open: number;
  in_progress: number;
  completed: number;
  cancelled: number;
  overdue: number;
  open_by_priority: Record<WorkOrderPriority, number>;
  total_open_estimated_cost: number;
}

export interface MetricsSummary {
  total_assets: number;
  assets_needing_attention: number;
  average_condition_score: number | null;
  by_status: Record<AssetStatus, number>;
  by_condition: Record<string, number>;
  by_asset_type: AssetTypeMetric[];
  work_orders: WorkOrderMetrics;
}

export interface AssetFilterParams {
  bbox?: string;
  type?: string;
  asset_type_id?: string;
  status?: AssetStatus;
  min_condition?: number;
  max_condition?: number;
  search?: string;
}

export interface AssetSummary {
  id: string;
  asset_tag: string;
  asset_type_id: string;
  asset_type_code: string;
  asset_type_label: string;
  asset_type_color: string;
  name: string;
  status: AssetStatus;
  condition_score: number | null;
  install_date: string | null;
  attributes: Record<string, unknown>;
  longitude: number;
  latitude: number;
  inspection_count: number;
  open_work_order_count: number;
  created_at: string;
  updated_at: string;
}

export interface PaginatedList<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface AssetListParams extends AssetFilterParams {
  limit?: number;
  offset?: number;
}

export interface InspectionListParams {
  asset_id?: string;
  status?: InspectionStatus;
  result_code_id?: string;
  min_score?: number;
  max_score?: number;
  inspector?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface WorkOrderListParams {
  status?: WorkOrderStatus;
  priority?: WorkOrderPriority;
  asset_id?: string;
  overdue?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export type OfficeSection = "assets" | "inspections" | "work-orders";

export interface OfficeNavigationTarget {
  section: OfficeSection;
  assetId?: string;
  assetLabel?: string;
  inspectionId?: string;
  action?: "log-inspection" | "create-work-order";
  nonce: number;
}

export interface TemporaryPermitGraphic {
  id: string;
  permit_number: string;
  title: string;
  status: string;
  site_address: string | null;
  permit_subtype_name: string;
  longitude: number;
  latitude: number;
}

export interface MapNavigationTarget {
  assetId?: string;
  permitGraphic?: TemporaryPermitGraphic;
  nonce: number;
}

export interface InspectionResultCode {
  id: string;
  code: string;
  label: string;
  description: string | null;
  color: string;
  auto_create_inspection: boolean;
  followup_interval_days: number | null;
  followup_notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InspectionResultCodeInput {
  code: string;
  label: string;
  description: string | null;
  color: string;
  auto_create_inspection: boolean;
  followup_interval_days: number | null;
  followup_notes: string | null;
  is_active: boolean;
}

export interface MaintenanceSchedule {
  id: string;
  name: string;
  asset_type_id: string;
  asset_type_code: string;
  asset_type_label: string;
  asset_type_color: string;
  eligible_asset_count: number;
  task_type: ScheduleTaskType;
  interval_days: number;
  next_run_date: string;
  last_run_at: string | null;
  default_title: string | null;
  default_priority: WorkOrderPriority;
  default_inspector_name: string | null;
  default_notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MaintenanceScheduleInput {
  name: string;
  asset_type_id: string;
  task_type: ScheduleTaskType;
  interval_days: number;
  next_run_date?: string | null;
  default_title: string | null;
  default_priority: WorkOrderPriority;
  default_inspector_name: string | null;
  default_notes: string | null;
  is_active: boolean;
}

export interface ScheduleRunSummary {
  schedules_processed: number;
  inspections_created: number;
  work_orders_created: number;
  skipped_existing: number;
  limit_reached: boolean;
}
